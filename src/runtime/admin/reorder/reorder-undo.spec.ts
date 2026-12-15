import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, nextTick, reactive, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useReorderUndo } from './reorder-undo'
import type Cwa from '#cwa/cwa'

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))

vi.mock('#cwa/composables/public/cwa-toast', () => ({
  useCwaToast: () => toast,
}))

const GROUP = '/_/component_groups/main'

function setup() {
  const orders = reactive<Record<string, string[]>>({ [GROUP]: ['/a', '/b'] })
  const page = ref('/_/pages/home')
  const refreshed: string[][] = []
  let orderAfterRefresh: string[] | undefined
  const $cwa = {
    resources: {
      getOrderedPositionsForGroup: (iri: string) => orders[iri],
      displayPageIri: computed(() => page.value),
    },
    resourcesManager: {
      queueComponentGroupWrite: vi.fn(async (_iri: string, write: () => Promise<void>) => write()),
      refreshComponentGroupOrder: vi.fn(async (iri: string) => {
        orderAfterRefresh && (orders[iri] = orderAfterRefresh)
        refreshed.push(orders[iri]!)
      }),
    },
  } as unknown as Cwa
  let undo!: ReturnType<typeof useReorderUndo>
  const wrapper = mount(defineComponent({
    setup() {
      undo = useReorderUndo($cwa)
      return () => null
    },
  }))
  const moveBack = vi.fn()
  const clickUndo = () => toast.show.mock.calls.at(-1)![0].actions[0].onClick()
  return {
    orders,
    page,
    wrapper,
    moveBack,
    clickUndo,
    $cwa,
    offer: () => undo.offer(GROUP, moveBack),
    changeOnServer: (order: string[]) => {
      orderAfterRefresh = order
    },
  }
}

afterEach(() => {
  toast.show.mockReset()
  toast.dismiss.mockReset()
})

describe('useReorderUndo', () => {
  test('offers Undo for the move just made', () => {
    const { offer } = setup()

    offer()

    expect(toast.show).toHaveBeenCalledWith(expect.objectContaining({ id: 'cwa-order-changed', title: 'Order changed', actions: [expect.objectContaining({ label: 'Undo' })] }))
  })

  test('is withdrawn when the group\'s order changes', async () => {
    const { offer, orders } = setup()
    offer()

    orders[GROUP] = ['/b', '/a']
    await nextTick()

    expect(toast.dismiss).toHaveBeenCalledWith('cwa-order-changed')
  })

  test('is withdrawn when the group gains a position', async () => {
    const { offer, orders } = setup()
    offer()

    orders[GROUP] = ['/a', '/b', '/c']
    await nextTick()

    expect(toast.dismiss).toHaveBeenCalledWith('cwa-order-changed')
  })

  test('is withdrawn when the page on screen changes', async () => {
    const { offer, page } = setup()
    offer()

    page.value = '/_/pages/other'
    await nextTick()

    expect(toast.dismiss).toHaveBeenCalledWith('cwa-order-changed')
  })

  test('is withdrawn when it unmounts', () => {
    const { offer, wrapper } = setup()
    offer()

    wrapper.unmount()

    expect(toast.dismiss).toHaveBeenCalledWith('cwa-order-changed')
  })

  test('nothing is withdrawn while nothing is offered', async () => {
    const { orders, wrapper } = setup()

    orders[GROUP] = ['/b', '/a']
    await nextTick()
    wrapper.unmount()

    expect(toast.dismiss).not.toHaveBeenCalled()
  })

  test('Undo re-reads the order in the group\'s write queue, then moves back', async () => {
    const { offer, clickUndo, moveBack, $cwa } = setup()
    offer()

    await clickUndo()

    expect($cwa.resourcesManager.queueComponentGroupWrite).toHaveBeenCalledWith(GROUP, expect.any(Function))
    expect($cwa.resourcesManager.refreshComponentGroupOrder).toHaveBeenCalledWith(GROUP)
    expect(moveBack).toHaveBeenCalledOnce()
  })

  test('Undo overwrites nothing when the order changed elsewhere', async () => {
    const { offer, clickUndo, moveBack, changeOnServer } = setup()
    offer()
    changeOnServer(['/b', '/a'])

    await clickUndo()
    await flushPromises()

    expect(moveBack).not.toHaveBeenCalled()
    expect(toast.show).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Order not undone' }))
  })
})
