// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import { disabledReasons, disabledTitle, menuGroups } from '../core/ui/menu-entries'
import type { MenuEntry } from '../core/ui/menu-entries'
import Menu from './Menu.vue'
import { failingInk, shownFill } from '../../../../../test/utils/kit-css'

enableAutoUnmount(afterEach)

afterEach(async () => {
  document.querySelector<HTMLElement>('[data-testid="confirm-keep"]')?.click()
  await flushPromises()
})

const items = [
  { label: 'Cancel schedule', value: 'cancel' },
  { group: null, items: [{ label: 'Add before', value: 'before' }, { label: 'Add after', value: 'after', disabled: true, disabledReason: 'Main is full' }] },
  { group: 'More', items: [{ label: 'Clone', value: 'clone', testId: 'menu-clone' }, { label: 'Delete', value: 'delete', tone: 'danger' as const }] },
]

async function openMenu(onSelect = vi.fn(), entries: MenuEntry[] = items) {
  const wrapper = mount(Menu, {
    props: { items: entries, label: 'More actions', open: true, onSelect },
    slots: { default: () => h('button', { type: 'button' }, '⋮') },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, onSelect, menu: document.querySelector<HTMLElement>('[data-testid="kit-menu"]')! }
}

function row(menu: HTMLElement, label: string) {
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.trim().startsWith(label))!
}

function alert() {
  return document.querySelector<HTMLElement>('[data-testid="confirm"]')
}

async function shownAlert() {
  await vi.waitFor(() => expect(alert()).not.toBeNull())
  await flushPromises()
  return alert()!
}

async function key(target: Element, name: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  await flushPromises()
}

describe('menuGroups (#459)', () => {
  test('keeps loose items in their own group, never merged into a group given before them, and drops empty groups', () => {
    const entries = [...items, { group: 'Empty', items: [] }, { label: 'Discard', value: 'discard' }]

    expect(menuGroups(entries).map(group => [group.group, group.items.map(item => item.label)])).toEqual([
      [null, ['Cancel schedule']],
      [null, ['Add before', 'Add after']],
      ['More', ['Clone', 'Delete']],
      [null, ['Discard']],
    ])
  })
})

describe('CwaUiMenu (#459)', () => {
  test('a named menu with a separator between groups and a group label, whose disabled item is only greyed out: announced as disabled, never described by its reason', async () => {
    const { menu } = await openMenu()

    expect(menu.getAttribute('role')).toBe('menu')
    expect(menu.getAttribute('aria-label')).toBe('More actions')
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(2)
    expect(menu.textContent).toContain('More')
    const disabled = row(menu, 'Add after')
    expect(disabled.getAttribute('aria-disabled')).toBe('true')
    expect(disabled.hasAttribute('disabled')).toBe(false)
    expect(disabled.hasAttribute('aria-describedby')).toBe(false)
    expect(disabled.textContent!.trim()).toBe('Add after')
    expect(disabled.querySelector('.cwa\\:opacity-50')).not.toBeNull()
    expect(menu.textContent).not.toContain('Main is full')
    expect(document.querySelector('[data-testid="menu-item-why"]')).toBeNull()
  })

  test('on touch every row is the hit height, so a tap lands on the row meant', async () => {
    const { menu } = await openMenu()

    const rows = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => row.classList.contains('cwa:pointer-coarse:min-h-hit'))).toBe(true)
  })

  test('an item with a dot shows it, round and 8px, before its words and hidden from screen readers; one without has none', async () => {
    const { menu } = await openMenu(vi.fn(), [{ label: 'Hero', value: 'a', description: 'Draft', dot: 'cwa:bg-warning' }, { label: 'Text', value: 'b' }])
    const dot = row(menu, 'Hero').querySelector('[data-testid="menu-dot"]')!

    expect(dot.className).toEqual(expect.stringContaining('cwa:size-2 cwa:shrink-0 cwa:rounded-full cwa:bg-warning'))
    expect(dot.getAttribute('aria-hidden')).toBe('true')
    expect(row(menu, 'Hero').firstElementChild).toBe(dot)
    expect(row(menu, 'Hero').textContent?.trim()).toBe('HeroDraft')
    expect(row(menu, 'Text').querySelector('[data-testid="menu-dot"]')).toBeNull()
  })

  test('choosing an item emits it', async () => {
    const { menu, onSelect } = await openMenu()

    menu.querySelector<HTMLElement>('[data-testid="menu-clone"]')!.click()
    await flushPromises()
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ value: 'clone' }))
  })

  test('the arrow keys reach a disabled item, so a keyboard user can find it', async () => {
    const { menu } = await openMenu()

    for (const label of ['Cancel schedule', 'Add before', 'Add after']) {
      await key(document.activeElement!, 'ArrowDown')
      expect(document.activeElement).toBe(row(menu, label))
    }
  })

  test.each([
    ['a click', (element: HTMLElement) => element.click()],
    ['Enter', (element: HTMLElement) => key(element, 'Enter')],
    ['Space', (element: HTMLElement) => key(element, ' ')],
  ])('choosing a disabled item by %s never runs it: an alert titled for it gives its reason, the menu stays open, and OK closes it and puts focus back on the item', async (_, choose) => {
    const onSelect = vi.fn()
    const { menu, wrapper } = await openMenu(onSelect, [{ label: 'Add after', value: 'after', disabled: true, disabledReason: 'Main is full', onSelect }])
    const disabled = row(menu, 'Add after')
    disabled.focus()

    await choose(disabled)

    const shown = await shownAlert()
    expect(shown.getAttribute('role')).toBe('alertdialog')
    expect(shown.querySelector(`[id="${shown.getAttribute('aria-labelledby')}"]`)!.textContent!.trim()).toBe('Can\'t add after')
    expect(shown.querySelector(`[id="${shown.getAttribute('aria-describedby')}"]`)!.textContent!.trim()).toBe('Main is full')
    expect([...shown.querySelectorAll('button')].map(button => button.textContent!.trim())).toEqual(['OK'])
    expect(onSelect).not.toHaveBeenCalled()
    expect(wrapper.emitted('select')).toBeUndefined()
    expect(wrapper.emitted('update:open')).toBeUndefined()
    expect(document.querySelector('[data-testid="kit-menu"]')).not.toBeNull()

    shown.querySelector<HTMLElement>('[data-testid="confirm-keep"]')!.click()
    await flushPromises()
    expect(alert()).toBeNull()
    expect(document.querySelector('[data-testid="kit-menu"]')).not.toBeNull()
    expect(document.activeElement).toBe(row(menu, 'Add after'))
  })

  test('several reasons are listed, and Escape closes the alert and leaves the menu open', async () => {
    const { menu, wrapper } = await openMenu(vi.fn(), [
      { label: 'Add before', value: 'before', disabled: true, reasons: ['Main content is full', 'Not allowed here'] },
      { label: 'Add after', value: 'after' },
    ])
    row(menu, 'Add before').click()

    const shown = await shownAlert()
    expect([...shown.querySelectorAll('li')].map(item => item.textContent!.trim())).toEqual(['Main content is full', 'Not allowed here'])
    expect(await axe(shown)).toHaveNoViolations()

    await key(document.activeElement!, 'Escape')
    expect(alert()).toBeNull()
    expect(document.querySelector('[data-testid="kit-menu"]')).not.toBeNull()
    expect(wrapper.emitted('update:open')).toBeUndefined()
    expect(document.activeElement).toBe(row(menu, 'Add before'))
  })

  test('a disabled item with no reason runs nothing, opens nothing and leaves the menu open', async () => {
    const onSelect = vi.fn()
    const { menu, wrapper } = await openMenu(onSelect, [{ label: 'Unsafe link', disabled: true, onSelect }, { label: 'Add after', value: 'after' }])

    row(menu, 'Unsafe link').click()
    await new Promise(resolve => setTimeout(resolve, 50))
    await flushPromises()

    expect(alert()).toBeNull()
    expect(onSelect).not.toHaveBeenCalled()
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })

  test('has no axe violations', async () => {
    await openMenu()

    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('opens at a point with no trigger, carries its attributes onto the panel, and shows a header above the items', async () => {
    mount(Menu, {
      props: { items: [{ label: 'Add after', value: 'after' }], label: 'Clone next to Hero', open: true, at: { x: 40, y: 60 } },
      attrs: { 'data-testid': 'clone-menu' },
      slots: { header: () => h('p', { 'data-testid': 'menu-header' }, 'Clone next to Hero') },
      attachTo: document.body,
    })
    await flushPromises()

    const menu = document.querySelector<HTMLElement>('[data-testid="clone-menu"]')!
    expect(menu.getAttribute('role')).toBe('menu')
    expect(menu.firstElementChild!.getAttribute('data-testid')).toBe('menu-header')
    expect(menu.querySelector('[role="menuitem"]')!.textContent).toContain('Add after')
    expect(document.querySelector('[aria-haspopup="menu"]')).toBeNull()
  })
})

describe('a disabled menu item\'s alert', () => {
  test.each([
    ['Add before', 'Can\'t add before'],
    ['Visit /about', 'Can\'t visit /about'],
    ['URL', 'Can\'t URL'],
  ])('is titled from %s as %s', (label, title) => {
    expect(disabledTitle({ label })).toBe(title)
  })

  test('takes the title it is given over one made from the label', () => {
    expect(disabledTitle({ label: 'Nothing can be placed here', reasonsTitle: 'Nothing can be placed here' })).toBe('Nothing can be placed here')
  })

  test('gives its reasons, else its one reason, else none', () => {
    expect(disabledReasons({ label: 'Add', reasons: ['Full', 'Not allowed'], disabledReason: 'Ignored' })).toEqual(['Full', 'Not allowed'])
    expect(disabledReasons({ label: 'Add', disabledReason: 'Full' })).toEqual(['Full'])
    expect(disabledReasons({ label: 'Add' })).toEqual([])
  })
})

describe('text on a highlighted menu item (#660)', () => {
  test('a danger item and an item\'s description are at least 4.5:1 on the highlight, in both themes', async () => {
    const { menu } = await openMenu(vi.fn(), [
      { label: 'Move', value: 'move', description: 'To another group' },
      { label: 'Delete', value: 'delete', tone: 'danger', description: 'Removes it everywhere' },
    ])

    for (const label of ['Move', 'Delete']) {
      const item = row(menu, label)
      item.setAttribute('data-highlighted', '')
      expect(shownFill(item)).toBe('menu-highlight')
      expect(failingInk(item)).toEqual([])
    }
  })
})
