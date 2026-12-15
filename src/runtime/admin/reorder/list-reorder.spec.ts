import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useListReorder } from './list-reorder'
import type { CwaResource } from '#cwa/resources/resource-utils'

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }))
const resourcesManager = vi.hoisted(() => ({ errors: [] as unknown[], removeError: vi.fn() }))

vi.mock('#cwa/composables/public/cwa-toast', () => ({
  useCwaToast: () => toast,
}))

vi.mock('#cwa/composables/public/cwa', () => ({
  useCwa: () => ({ resourcesManager }),
}))

const UNDO_ID = 'cwa-list-order'

function item(iri: string) {
  return { '@id': iri, '@type': 'Item', '_metadata': { persisted: true } } as unknown as CwaResource
}

function setup() {
  const items = ref([item('/a'), item('/b'), item('/c')])
  const enabled = ref(true)
  const save = vi.fn()
  const announce = vi.fn()
  let reorder!: ReturnType<typeof useListReorder>
  const wrapper = mount(defineComponent({
    setup() {
      reorder = useListReorder({
        items,
        itemFor: resource => resource,
        shown: () => true,
        enabled: () => enabled.value,
        save,
        reload: vi.fn(),
        announce,
      })
      return () => null
    },
  }))
  const nudge = (iri: string, by: 1 | -1) => reorder.context.nudge(iri, by, iri)
  const undoOffers = () => toast.show.mock.calls.filter(([options]) => options.id === UNDO_ID)
  const clickUndo = () => undoOffers().at(-1)![0].actions[0].onClick()
  const undoWithdrawn = () => toast.dismiss.mock.calls.some(([id]) => id === UNDO_ID)
  return { items, enabled, save, announce, wrapper, nudge, settle: () => reorder.settle(), undoOffers, clickUndo, undoWithdrawn }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  toast.show.mockReset()
  toast.dismiss.mockReset()
})

describe('useListReorder Undo', () => {
  test('a saved move offers Undo back to the order before it', async () => {
    const { nudge, settle, save, undoOffers } = setup()

    nudge('/a', 1)
    await settle()

    expect(save).toHaveBeenCalledWith([item('/b'), item('/a'), item('/c')])
    expect(undoOffers()).toHaveLength(1)
  })

  test('a row moved away and back offers none', async () => {
    const { nudge, settle, undoOffers } = setup()

    nudge('/a', 1)
    nudge('/a', -1)
    await settle()

    expect(undoOffers()).toHaveLength(0)
  })

  test('another move takes the earlier Undo away', async () => {
    const { nudge, settle, undoWithdrawn } = setup()
    nudge('/a', 1)
    await settle()
    toast.dismiss.mockReset()

    nudge('/c', -1)

    expect(undoWithdrawn()).toBe(true)
  })

  test('Undo puts the order back, says so and offers no Undo of its own', async () => {
    const { nudge, settle, clickUndo, items, save, announce, undoOffers } = setup()
    nudge('/a', 1)
    await settle()

    clickUndo()
    await flushPromises()

    expect(items.value.map(each => each['@id'])).toEqual(['/a', '/b', '/c'])
    expect(save).toHaveBeenLastCalledWith([item('/a'), item('/b'), item('/c')])
    expect(announce).toHaveBeenLastCalledWith('Order put back')
    expect(undoOffers()).toHaveLength(1)
  })

  test('Undo does nothing while reordering is not allowed', async () => {
    const { nudge, settle, clickUndo, enabled, save } = setup()
    nudge('/a', 1)
    await settle()
    enabled.value = false

    clickUndo()
    await flushPromises()

    expect(save).toHaveBeenCalledOnce()
  })

  test('leaving takes Undo away, and a later Undo does nothing', async () => {
    const { nudge, settle, clickUndo, wrapper, save, undoWithdrawn } = setup()
    nudge('/a', 1)
    await settle()

    wrapper.unmount()
    clickUndo()
    await flushPromises()

    expect(undoWithdrawn()).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })

  test('a move still waiting when it unmounts is sent, offering no Undo', async () => {
    const { nudge, wrapper, save, undoOffers } = setup()
    nudge('/a', 1)

    wrapper.unmount()
    await flushPromises()

    expect(save).toHaveBeenCalledWith([item('/b'), item('/a'), item('/c')])
    expect(undoOffers()).toHaveLength(0)
  })
})
