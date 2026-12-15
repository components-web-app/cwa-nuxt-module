// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { h, nextTick, reactive, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import List from './List.vue'
import ListRow from '../../core/admin/ListRow.vue'
import { axe } from '../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  show: vi.fn(),
  dismiss: vi.fn(),
  push: vi.fn(),
  route: null as any,
  errors: null as any,
}))

vi.mock('consola')

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  mocks.route = reactive({ name: '_cwa-shop-methods', params: {} as Record<string, string>, query: {} as Record<string, any> })
  const mod = await vi.importActual<typeof import('vue-router')>('vue-router')
  return { ...mod, useRoute: () => mocks.route, useRouter: () => ({ push: mocks.push, replace: vi.fn() }) }
})

vi.mock('#cwa/composables/public/cwa-toast', () => ({ useCwaToast: () => ({ show: mocks.show, dismiss: mocks.dismiss }) }))

vi.mock('#cwa/composables/public/cwa', () => ({
  useCwa: () => ({
    fetch: mocks.fetch,
    resources: { getResource: (iri: string) => ref(iri === '/m/card' ? { data: { '@id': iri, 'name': 'Card', 'position': 7 } } : null) },
    resourcesManager: {
      get errors() {
        return mocks.errors
      },
      removeError: (id: number) => mocks.errors.splice(mocks.errors.findIndex((error: any) => error.timestamp === id), 1),
    },
  }),
}))

const methods = ['Card', 'PayPal', 'Invoice', 'Cash'].map(name => ({ '@id': `/m/${name.toLowerCase()}`, name }))
let serverOrder = methods
let save: ReturnType<typeof vi.fn>

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function mountList(props: Record<string, unknown> = {}) {
  const wrapper = mount(List, {
    props: {
      title: 'Methods',
      fetchUrl: '/methods',
      noun: 'methods',
      columns: [{ label: 'Method' }],
      orderOptions: [{ label: 'Checkout order', value: { position: 'asc' } }, { label: 'A to Z', value: { name: 'asc' } }],
      searchLabel: 'Search methods',
      reorder: save,
      ...props,
    } as any,
    slots: { item: ({ data, link }: any) => h(ListRow, { to: link, title: data.name }) },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const rowElements = () => [...document.querySelectorAll<HTMLElement>('[data-testid="list-row"]')].filter(row => !row.closest('[inert]'))
const shownOrder = () => rowElements().map(row => row.querySelector('[data-testid="list-row-link"]')!.textContent)
const handles = () => [...document.querySelectorAll<HTMLElement>('[data-testid="list-row-handle"]')]
const handle = (name: string) => document.querySelector<HTMLElement>(`[aria-label="Move ${name}"]`)!
const sentOrders = () => save.mock.calls.map(([items]) => items.map((item: any) => item.name).join(' '))
const offered = () => mocks.show.mock.calls.map(([toast]) => toast)
const announced = () => document.querySelector('[data-testid="list-announcer"]')!.textContent

async function press(name: string, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  handle(name).dispatchEvent(event)
  await nextTick()
  await nextTick()
  return event
}

function pointer(target: EventTarget, type: string, y: number) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: 20, clientY: y, bubbles: true, cancelable: true }))
}

async function drag(name: string, toY: number) {
  const { top } = handle(name).closest('[role="row"]')!.getBoundingClientRect()
  pointer(handle(name), 'pointerdown', top + 32)
  pointer(window, 'pointermove', toY)
  await nextTick()
}

async function drop(name: string, toY: number) {
  await drag(name, toY)
  pointer(window, 'pointerup', toY)
  await flushPromises()
}

describe('CwaAdminList reorder (#494)', () => {
  beforeEach(() => {
    mocks.route.query = {}
    mocks.errors = reactive([])
    serverOrder = methods
    save = vi.fn(async () => undefined)
    mocks.fetch.mockImplementation(() => ({ response: Promise.resolve({ _data: { member: [...serverOrder], totalItems: serverOrder.length } }) }))
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const index = rowElements().indexOf(this)
      return new DOMRect(0, index < 0 ? 0 : index * 64, index < 0 ? 0 : 600, index < 0 ? 0 : 64)
    })
    HTMLElement.prototype.animate = vi.fn() as any
    HTMLElement.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('handles', () => {
    test('a list given reorder has a handle in each row, named for it, and stays a list of links', async () => {
      await mountList()
      expect(handles().map(each => each.getAttribute('aria-label'))).toEqual(['Move Card', 'Move PayPal', 'Move Invoice', 'Move Cash'])
      expect(handles()[0]!.title).toBe('Drag, or press the up or down arrow key')
      expect(handles()[0]!.closest('a')).toBeNull()
      expect(shownOrder()).toHaveLength(4)
    })

    test('a handle is a touch target that does not scroll the page, with a focus ring', async () => {
      await mountList()
      const classes = [...handles()[0]!.classList]
      expect(classes).toEqual(expect.arrayContaining(['cwa:touch-none', 'cwa:pointer-coarse:size-hit']))
      expect(drawsFocusRing(classes)).toBe(true)
    })

    test('a list without reorder has none', async () => {
      await mountList({ reorder: undefined })
      expect(shownOrder()).toHaveLength(4)
      expect(handles()).toHaveLength(0)
    })

    test.each([
      ['searched', { search: 'card' }],
      ['filtered', { 'state[]': ['on'] }],
      ['sorted another way', { 'order[name]': 'asc' }],
      ['sorted by its own field, reversed', { 'order[position]': 'desc' }],
    ])('a list that is %s has none', async (_, query) => {
      mocks.route.query = query
      await mountList()
      expect(shownOrder()).toHaveLength(4)
      expect(handles()).toHaveLength(0)
    })

    test('choosing the list\'s own order again brings them back', async () => {
      mocks.route.query = { 'order[position]': 'asc', 'perPage': '20' }
      await mountList()
      expect(handles()).toHaveLength(4)
    })

    test('a list with more pages has none', async () => {
      mocks.fetch.mockImplementation(() => ({ response: Promise.resolve({ _data: { member: methods, totalItems: 5 } }) }))
      await mountList()
      expect(shownOrder()).toHaveLength(4)
      expect(handles()).toHaveLength(0)
    })

    test('a single row has none', async () => {
      serverOrder = methods.slice(0, 1)
      await mountList()
      expect(shownOrder()).toHaveLength(1)
      expect(handles()).toHaveLength(0)
    })

    test('has no axe violations', async () => {
      await mountList()
      expect(handles()).toHaveLength(4)
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })

  describe('dragging', () => {
    test('the rows stay put while dragging, with a line where the row would go; the drop moves it and saves every item in its new order', async () => {
      await mountList()
      await drag('Card', 170)
      expect(shownOrder()).toEqual(['Card', 'PayPal', 'Invoice', 'Cash'])
      const ghost = document.querySelector<HTMLElement>('[data-testid="drag-ghost"]')!
      expect(ghost.textContent!.trim()).toBe('Card')
      expect([ghost.style.width, ghost.style.height, ghost.style.translate]).toEqual(['600px', '64px', '0px 138px'])
      expect(ghost.querySelector('[class*="opacity-40"]')).toBeNull()
      expect(document.querySelector<HTMLElement>('[data-testid="list-drop-line"]')!.style).toMatchObject({ top: '190.5px', left: '0px', width: '600px', height: '3px' })
      expect(rowElements()[0]!.classList).toContain('cwa:opacity-40')
      expect(save).not.toHaveBeenCalled()

      pointer(window, 'pointerup', 170)
      await flushPromises()
      expect(shownOrder()).toEqual(['PayPal', 'Invoice', 'Card', 'Cash'])
      expect(sentOrders()).toEqual(['PayPal Invoice Card Cash'])
      expect(ghost.isConnected).toBe(false)
      expect(announced()).toBe('Card, position 3 of 4')
    })

    test('the save gets each item as the store has it now', async () => {
      await mountList()
      await drop('Card', 170)
      expect(save.mock.calls[0]![0][2]).toEqual({ '@id': '/m/card', 'name': 'Card', 'position': 7 })
    })

    test('the click that ends a drag opens no row', async () => {
      await mountList()
      const clicked = vi.fn()
      document.body.addEventListener('click', clicked)
      await drag('Card', 170)
      pointer(window, 'pointerup', 170)
      rowElements()[2]!.querySelector('[data-testid="list-row-link"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      document.body.removeEventListener('click', clicked)
      expect(clicked).not.toHaveBeenCalled()
    })

    test('a drop where it started saves nothing', async () => {
      await mountList()
      await drop('Card', 40)
      expect(save).not.toHaveBeenCalled()
      expect(mocks.show).not.toHaveBeenCalled()
    })

    test('rows slide to their place, never under reduced motion', async () => {
      await mountList()
      await drop('Card', 170)
      expect(HTMLElement.prototype.animate).toHaveBeenCalledTimes(3)

      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
      await drop('Card', 10)
      expect(shownOrder()[0]).toBe('Card')
      expect(HTMLElement.prototype.animate).toHaveBeenCalledTimes(3)
    })

    test('a drop while the list is loading again changes nothing', async () => {
      const wrapper = await mountList()
      await drag('Card', 170)
      mocks.fetch.mockReturnValue({ response: new Promise(() => {}) })
      ;(wrapper.vm as any).reload()
      await nextTick()
      expect(handle('Card').getAttribute('aria-disabled')).toBe('true')
      pointer(window, 'pointerup', 170)
      await flushPromises()
      expect(save).not.toHaveBeenCalled()
      expect(shownOrder()[0]).toBe('Card')
    })
  })

  describe('arrow keys', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    test('move the row at once, keep focus on its handle, say its place, and save quick repeats once', async () => {
      await mountList()
      handle('Card').focus()
      expect((await press('Card', 'ArrowDown')).defaultPrevented).toBe(true)
      expect(shownOrder()).toEqual(['PayPal', 'Card', 'Invoice', 'Cash'])
      expect(announced()).toBe('Card, position 2 of 4')
      vi.advanceTimersByTime(300)
      await press('Card', 'ArrowDown')
      await press('Card', 'ArrowDown')
      await press('Card', 'ArrowUp')
      expect(document.activeElement).toBe(handle('Card'))
      vi.advanceTimersByTime(399)
      expect(save).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      await flushPromises()
      expect(sentOrders()).toEqual(['PayPal Invoice Card Cash'])
      offered()[0].actions[0].onClick()
      await flushPromises()
      expect(shownOrder()).toEqual(['Card', 'PayPal', 'Invoice', 'Cash'])
    })

    test.each([['Card', 'ArrowUp', {}], ['Cash', 'ArrowDown', {}], ['PayPal', 'ArrowDown', { altKey: true }], ['PayPal', 'Enter', {}]])('%s with %s %o moves nothing', async (name, key, init) => {
      await mountList()
      await press(name, key, init)
      vi.runAllTimers()
      expect(shownOrder()).toEqual(['Card', 'PayPal', 'Invoice', 'Cash'])
      expect(save).not.toHaveBeenCalled()
    })

    test('moving a row away and back offers no Undo', async () => {
      await mountList()
      await press('Card', 'ArrowDown')
      await press('Card', 'ArrowUp')
      vi.runAllTimers()
      await flushPromises()
      expect(mocks.show).not.toHaveBeenCalled()
    })

    test('leaving the page sends the waiting move and takes Undo away', async () => {
      const wrapper = await mountList()
      await press('Card', 'ArrowDown')
      wrapper.unmount()
      await flushPromises()
      expect(sentOrders()).toEqual(['PayPal Card Invoice Cash'])
      expect(mocks.dismiss).toHaveBeenLastCalledWith('cwa-list-order')
      expect(mocks.show).not.toHaveBeenCalled()
    })

    test('a reload sends the waiting move first, so it never brings back the old order', async () => {
      const saving = deferred()
      save.mockReturnValueOnce(saving.promise)
      const wrapper = await mountList()
      await press('Card', 'ArrowDown')
      mocks.fetch.mockClear()
      ;(wrapper.vm as any).reload()
      await flushPromises()
      expect(save).toHaveBeenCalledTimes(1)
      expect(mocks.fetch).not.toHaveBeenCalled()
      saving.resolve()
      await flushPromises()
      expect(mocks.fetch).toHaveBeenCalledTimes(1)
    })
  })

  describe('saving', () => {
    test('moves made while a save is in flight go in one more save with the newest order, and Undo goes back to before them all', async () => {
      const first = deferred()
      save.mockReturnValueOnce(first.promise)
      await mountList()
      await drop('Card', 100)
      await drop('Cash', 10)
      await drop('Invoice', 10)
      expect(sentOrders()).toEqual(['PayPal Card Invoice Cash'])
      expect(mocks.show).not.toHaveBeenCalled()

      first.resolve()
      await flushPromises()
      expect(sentOrders().slice(1)).toEqual(['Invoice Cash PayPal Card'])
      expect(offered()).toHaveLength(1)
      offered()[0].actions[0].onClick()
      await flushPromises()
      expect(sentOrders().at(-1)).toBe('Card PayPal Invoice Cash')
    })

    test('Undo puts the order back on screen, saves it, says so and offers no Undo of its own', async () => {
      await mountList()
      await drop('Card', 170)
      expect(offered()).toEqual([expect.objectContaining({ id: 'cwa-list-order', tone: 'success', title: 'Order changed', duration: 10_000 })])
      offered()[0].actions[0].onClick()
      await flushPromises()
      expect(shownOrder()).toEqual(['Card', 'PayPal', 'Invoice', 'Cash'])
      expect(sentOrders()).toEqual(['PayPal Invoice Card Cash', 'Card PayPal Invoice Cash'])
      expect(announced()).toBe('Order put back')
      expect(offered()).toHaveLength(1)
    })

    test('another move or a reload takes the earlier Undo away', async () => {
      const wrapper = await mountList()
      await drop('Card', 170)
      mocks.dismiss.mockClear()
      save.mockReturnValueOnce(new Promise(() => {}))
      await drop('Card', 10)
      expect(mocks.dismiss).toHaveBeenCalledWith('cwa-list-order')

      mocks.dismiss.mockClear()
      ;(wrapper.vm as any).reload()
      expect(mocks.dismiss).toHaveBeenCalledWith('cwa-list-order')
    })

    test('a save that throws puts the order back, says why, and reads the list again because part of it may have been saved', async () => {
      const saving = deferred()
      save.mockReturnValueOnce(saving.promise)
      await mountList()
      await drop('Card', 170)
      mocks.fetch.mockClear()
      mocks.fetch.mockReturnValueOnce({ response: new Promise(() => {}) })
      saving.reject({ statusCode: 422, data: { detail: 'Invoice must be last.' } })
      await flushPromises()
      expect(shownOrder()).toEqual(['Card', 'PayPal', 'Invoice', 'Cash'])
      expect(offered()).toEqual([{ id: 'cwa-list-order-error', tone: 'error', title: 'The new order couldn\'t be saved.', description: 'Invoice must be last.' }])
      expect(mocks.fetch).toHaveBeenCalledTimes(1)
    })

    test.each([
      [{ statusCode: 500 }, 'The server answered 500.'],
      [{ request: '/m/card' }, 'The server couldn\'t be reached.'],
      [new Error('x is undefined'), undefined],
    ])('a save that throws %o gives the reason %s', async (error, description) => {
      save.mockRejectedValueOnce(error)
      await mountList()
      await drop('Card', 170)
      expect(offered()[0].description).toBe(description)
    })

    test('a request refused through resourcesManager, which never throws, is a failed save too, with one message', async () => {
      const earlier = { timestamp: 1, statusCode: 500, detail: 'Another error' }
      mocks.errors.push(earlier)
      save.mockImplementationOnce(async () => {
        mocks.errors.push({ timestamp: 2, statusCode: 403, detail: 'Access Denied.' }, { timestamp: 3, statusCode: 403, detail: 'Access Denied.' })
      })
      await mountList()
      await drop('Card', 170)
      expect(shownOrder()).toEqual(['Card', 'PayPal', 'Invoice', 'Cash'])
      expect(offered()).toEqual([expect.objectContaining({ tone: 'error', description: 'Access Denied.' })])
      expect(mocks.errors).toEqual([earlier])
    })

    test('a failed save followed by a newer move that saves leaves the newer order and no error', async () => {
      const first = deferred()
      save.mockReturnValueOnce(first.promise)
      await mountList()
      await drop('Card', 100)
      await drop('Cash', 10)
      first.reject({ statusCode: 500 })
      await flushPromises()
      expect(shownOrder()).toEqual(['Cash', 'PayPal', 'Card', 'Invoice'])
      expect(sentOrders()).toHaveLength(2)
      expect(offered()).toEqual([expect.objectContaining({ title: 'Order changed' })])
    })

    test('a failure after one save worked goes back to what was saved', async () => {
      const first = deferred()
      save.mockReturnValueOnce(first.promise).mockRejectedValueOnce({ statusCode: 500 })
      await mountList()
      await drop('Card', 100)
      await drop('Cash', 10)
      mocks.fetch.mockReturnValueOnce({ response: new Promise(() => {}) })
      first.resolve()
      await flushPromises()
      expect(shownOrder()).toEqual(['PayPal', 'Card', 'Invoice', 'Cash'])
    })
  })
})
