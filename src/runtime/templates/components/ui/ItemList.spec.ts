// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { h, nextTick } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing, fadesFocusRingFromText } from '../../../../../test/utils/focus-ring'
import ItemList from './ItemList.vue'
import type { ItemListItem } from './ItemList.vue'

enableAutoUnmount(afterEach)

const items: ItemListItem[] = [
  { key: 'a', title: 'Opening keynote', sub: 'Main hall', end: '09:00' },
  { key: 'b', title: 'Habits that last', sub: 'Room 2', end: '10:30' },
  { key: 'c', title: 'Designing for change', end: '10:30', badge: 'Draft', dim: true },
]

function mountList(props: Record<string, unknown> = {}) {
  return mount(ItemList, {
    props: { label: 'Sessions', items, ...props },
    slots: { action: ({ item }: { item: ItemListItem }) => item.key === 'b' ? h('button', { 'type': 'button', 'data-testid': 'slides' }, 'Slides') : undefined },
    attachTo: document.body,
  })
}

const focused = () => document.activeElement?.textContent?.trim()

describe('CwaUiItemList', () => {
  test('is a named list in the order given, each row opened by its title', async () => {
    const wrapper = mountList()

    expect(wrapper.get('ul[role="list"]').attributes('aria-label')).toBe('Sessions')
    const open = wrapper.findAll('[data-testid="item-list-open"]')
    expect(open.map(button => button.text())).toEqual(['Opening keynote', 'Habits that last', 'Designing for change'])
    await open[1]!.trigger('click')
    expect(wrapper.emitted('open')).toEqual([['b']])
  })

  test('a row\'s button is described by its other text, the badge included', () => {
    const wrapper = mountList()
    const described = wrapper.findAll('[data-testid="item-list-open"]').map(button => button.attributes('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent!.trim()))

    expect(described).toEqual([['Main hall', '09:00'], ['Room 2', '10:30'], ['10:30', 'Draft']])
  })

  test('a flag is a danger badge that marks itself with a shape as well as its colour, read after the badge', async () => {
    const wrapper = mountList({ items: [{ key: 'a', title: 'Sign-in failed', end: '09:00', badge: 'Assistant', flag: 'Failed' }] })
    const flag = wrapper.get('[data-testid="item-list-flag"]')

    expect(flag.text()).toBe('Failed')
    expect(flag.classes().join(' ')).toContain('--cwa-color-danger')
    expect(flag.find('[data-testid="badge-mark"]').exists()).toBe(true)
    const described = wrapper.get('[data-testid="item-list-open"]').attributes('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent!.trim())
    expect(described).toEqual(['09:00', 'Assistant', 'Failed'])
    expect(await axe(wrapper.element)).toHaveNoViolations()
  })

  test('its action sits beside the row\'s button, above the area that opens the row, and never opens it', async () => {
    const wrapper = mountList()
    const action = wrapper.get('[data-testid="slides"]')

    expect(action.element.closest('[data-testid="item-list-open"]')).toBeNull()
    expect(wrapper.findAll('[data-testid="item-list-open"]')[1]!.classes()).toContain('cwa:after:inset-0')
    expect(action.element.parentElement!.className).toMatch(/cwa:relative cwa:z-1/)
    await action.trigger('click')
    expect(wrapper.emitted('open')).toBeUndefined()
  })

  test('the row\'s button draws its focus ring', () => {
    const classes = mountList().get('[data-testid="item-list-open"]').classes()

    expect(drawsFocusRing(classes)).toBe(true)
    expect(fadesFocusRingFromText(classes)).toBe(false)
  })

  test('without items it is loading, and never says it is empty', async () => {
    const wrapper = mountList({ items: undefined, empty: 'No sessions yet' })
    expect(wrapper.find('[data-testid="item-list-loading"]').exists()).toBe(true)
    expect(wrapper.get('[role="status"]').text()).toBe('Loading Sessions')
    expect(wrapper.text()).not.toContain('No sessions yet')

    await wrapper.setProps({ items: [] })
    expect(wrapper.find('[data-testid="item-list-loading"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="item-list-empty"]').text()).toBe('No sessions yet')
  })

  test('a failed first load shows its message with Retry, neither loading nor empty', async () => {
    const wrapper = mountList({ items: undefined, failed: 'The sessions couldn\'t be loaded.' })

    expect(wrapper.get('[data-testid="alert"]').text()).toContain('The sessions couldn\'t be loaded.')
    expect(wrapper.get('[role="status"]').text()).toBe('The sessions couldn\'t be loaded.')
    expect(wrapper.find('[data-testid="item-list-loading"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="item-list-empty"]').exists()).toBe(false)
    await wrapper.get('[data-testid="item-list-retry"]').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  test('a failed refresh keeps the rows already loaded, and once Retry works focus goes to the list instead of being lost with the button', async () => {
    const wrapper = mountList({ failed: 'The sessions couldn\'t be loaded.' })
    expect(wrapper.findAll('[data-testid="item-list-row"]')).toHaveLength(3)

    wrapper.get<HTMLButtonElement>('[data-testid="item-list-retry"]').element.focus()
    await wrapper.setProps({ failed: undefined })
    await nextTick()
    expect(document.activeElement).toBe(wrapper.get('ul').element)
  })

  describe('focusItem', () => {
    test('focuses a row just added, in the same tick as the new items', async () => {
      const wrapper = mountList()
      wrapper.setProps({ items: [...items, { key: 'd', title: 'Lunch' }] })
      await wrapper.vm.focusItem('d')

      expect(focused()).toBe('Lunch')
    })

    test.each([
      ['the next row when one in the middle has gone', 'b', 'Designing for change'],
      ['the row before when the last has gone', 'c', 'Habits that last'],
    ])('focuses %s', async (_what, key, title) => {
      const wrapper = mountList()
      await wrapper.setProps({ items: items.filter(item => item.key !== key) })
      await wrapper.vm.focusItem(key)

      expect(focused()).toBe(title)
    })

    test('focuses the empty text when the only row has gone', async () => {
      const wrapper = mountList({ items: [items[0]], empty: 'No sessions yet' })
      await wrapper.setProps({ items: [] })
      await wrapper.vm.focusItem('a')

      expect(focused()).toBe('No sessions yet')
    })
  })

  test.each([
    ['with rows', {}],
    ['loading', { items: undefined }],
    ['empty', { items: [] }],
    ['failed with rows', { failed: 'The sessions couldn\'t be loaded.' }],
  ])('has no axe violations %s', async (_state, props) => {
    expect(await axe(mountList(props).element as HTMLElement)).toHaveNoViolations()
  })
})
