// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { axe, axeBehindModal } from '../../../../../test/utils/axe'
import { drag, onPhone } from '../../../../../test/utils/sheet-media'
import Menu from './Menu.vue'
import { failingInk, shownFill } from '../../../../../test/utils/kit-css'
import Button from './Button.vue'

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

function mountMenu(props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
  const onSelect = vi.fn()
  const wrapper = mount(Menu, {
    props: { items, label: 'More actions', onSelect, ...props },
    slots: { default: () => h('button', { 'type': 'button', 'data-testid': 'menu-trigger' }, '⋮'), ...slots },
    attachTo: document.body,
  })
  return { wrapper, onSelect, trigger: wrapper.get<HTMLElement>('[data-testid="menu-trigger"]').element }
}

async function tapOpen(props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
  const opened = mountMenu(props, slots)
  opened.trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
  await flushPromises()
  return { ...opened, sheet: document.querySelector<HTMLElement>('[data-testid="kit-menu-sheet"]'), menu: document.querySelector<HTMLElement>('[data-testid="kit-menu"]') }
}

function menuItems(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

function item(root: HTMLElement, label: string) {
  return menuItems(root).find(element => element.textContent?.trim().startsWith(label))!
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

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CwaUiMenu on a phone (#461)', () => {
  beforeEach(() => onPhone())

  test('an item with a dot shows it in the sheet too, before its words and hidden from screen readers', async () => {
    const { sheet } = await tapOpen({ items: [{ label: 'Hero', value: 'a', dot: 'cwa:bg-warning' }, { label: 'Text', value: 'b' }] })
    const dot = item(sheet!, 'Hero').querySelector('[data-testid="menu-dot"]')!

    expect(dot.className).toEqual(expect.stringContaining('cwa:size-2 cwa:shrink-0 cwa:rounded-full cwa:bg-warning'))
    expect(dot.getAttribute('aria-hidden')).toBe('true')
    expect(item(sheet!, 'Hero').firstElementChild).toBe(dot)
    expect(item(sheet!, 'Text').querySelector('[data-testid="menu-dot"]')).toBeNull()
  })

  test('opens as a bottom sheet titled by its label, with no Close, Apply or Discard of its own, holding the same named menu, never the anchored one', async () => {
    const { sheet, menu } = await tapOpen()

    expect(sheet!.getAttribute('role')).toBe('dialog')
    expect(document.getElementById(sheet!.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('More actions')
    expect([...sheet!.querySelectorAll('button')].filter(button => !menu!.contains(button))).toEqual([])
    expect(sheet!.contains(menu)).toBe(true)
    expect(menu!.getAttribute('role')).toBe('menu')
    expect(menu!.getAttribute('aria-label')).toBe('More actions')
    expect(document.querySelectorAll('[data-testid="kit-menu"]')).toHaveLength(1)
  })

  test('keeps the groups, separators, group label, a greyed disabled item with no reason text, and danger tone, at the full tap height', async () => {
    const { menu } = await tapOpen()

    expect(menu!.querySelectorAll('[role="separator"]')).toHaveLength(2)
    expect(menu!.querySelector('[role="group"][aria-labelledby]')).not.toBeNull()
    expect(document.getElementById(menu!.querySelector('[role="group"][aria-labelledby]')!.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('More')
    const disabled = item(menu!, 'Add after')
    expect(disabled.getAttribute('aria-disabled')).toBe('true')
    expect(disabled.hasAttribute('disabled')).toBe(false)
    expect(disabled.hasAttribute('aria-describedby')).toBe(false)
    expect(disabled.textContent!.trim()).toBe('Add after')
    expect(menu!.textContent).not.toContain('Main is full')
    expect(document.querySelector('[data-testid="menu-item-why"]')).toBeNull()
    expect(item(menu!, 'Delete').className).toContain('cwa:text-danger-fg')
    expect(item(menu!, 'Clone').className).toContain('cwa:min-h-hit')
    expect(item(menu!, 'Clone').getAttribute('data-testid')).toBe('menu-clone')
  })

  test('focus starts on the first item; the arrow keys reach a disabled item and wrap, Home and End jump, and a letter jumps to the next item starting with it', async () => {
    const { menu } = await tapOpen()

    expect(document.activeElement).toBe(item(menu!, 'Cancel schedule'))
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(item(menu!, 'Add before'))
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(item(menu!, 'Add after'))
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(item(menu!, 'Clone'))
    await key(document.activeElement!, 'End')
    expect(document.activeElement).toBe(item(menu!, 'Delete'))
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(item(menu!, 'Cancel schedule'))
    await key(document.activeElement!, 'd')
    expect(document.activeElement).toBe(item(menu!, 'Delete'))
    await key(document.activeElement!, 'Home')
    expect(document.activeElement).toBe(item(menu!, 'Cancel schedule'))
  })

  test('choosing an item emits it, closes the sheet and returns focus to the trigger', async () => {
    const { menu, onSelect, wrapper, trigger } = await tapOpen()

    item(menu!, 'Clone').click()
    await flushPromises()

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ value: 'clone' }))
    expect(wrapper.emitted('update:open')!.at(-1)).toEqual([false])
    expect(document.querySelector('[data-testid="kit-menu-sheet"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  test('a tap on a disabled item never runs it: an alert titled for it gives its reason over the sheet, which stays open, and OK puts focus back on the item', async () => {
    const { menu, onSelect, wrapper } = await tapOpen()

    item(menu!, 'Add after').click()
    const shown = await shownAlert()

    expect(shown.querySelector(`[id="${shown.getAttribute('aria-labelledby')}"]`)!.textContent!.trim()).toBe('Can\'t add after')
    expect(shown.querySelector(`[id="${shown.getAttribute('aria-describedby')}"]`)!.textContent!.trim()).toBe('Main is full')
    expect(onSelect).not.toHaveBeenCalled()
    expect(wrapper.emitted('update:open')!.at(-1)).toEqual([true])
    expect(document.querySelector('[data-testid="kit-menu-sheet"]')).not.toBeNull()
    expect(await axe(shown)).toHaveNoViolations()

    shown.querySelector<HTMLElement>('[data-testid="confirm-keep"]')!.click()
    await flushPromises()
    expect(alert()).toBeNull()
    expect(document.querySelector('[data-testid="kit-menu-sheet"]')).not.toBeNull()
    expect(document.activeElement).toBe(item(menu!, 'Add after'))
  })

  test('Escape closes the alert, never the sheet behind it', async () => {
    const { menu, wrapper } = await tapOpen()
    item(menu!, 'Add after').click()
    await shownAlert()

    await key(document.activeElement!, 'Escape')

    expect(alert()).toBeNull()
    expect(document.querySelector('[data-testid="kit-menu-sheet"]')).not.toBeNull()
    expect(wrapper.emitted('update:open')!.at(-1)).toEqual([true])
    expect(document.activeElement).toBe(item(menu!, 'Add after'))
  })

  test.each([
    ['a swipe down', async () => {
      drag(document.querySelector('[data-testid="kit-menu-sheet-grip"]')!, 100, [160, 220, 300])
      await new Promise(resolve => setTimeout(resolve, 260))
    }],
    ['Escape', () => key(document.activeElement!, 'Escape')],
    ['a tap on the scrim', async () => {
      await new Promise(resolve => setTimeout(resolve))
      document.querySelector('[data-testid="kit-menu-sheet-scrim"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    }],
  ])('%s closes it without choosing and returns focus to the trigger', async (_, close) => {
    const { onSelect, wrapper, trigger } = await tapOpen()

    await close()
    await flushPromises()

    expect(document.querySelector('[data-testid="kit-menu-sheet"]')).toBeNull()
    expect(wrapper.emitted('update:open')!.at(-1)).toEqual([false])
    expect(onSelect).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(trigger)
  })

  test('opened at a point with no trigger, it is still a sheet, carries its attributes onto the menu and hands its header the sheet, under the title', async () => {
    mount(Menu, {
      props: { items: [{ label: 'Add after', value: 'after' }], label: 'Clone next to Hero', open: true, at: { x: 40, y: 60 } },
      attrs: { 'data-testid': 'clone-menu' },
      slots: { header: ({ sheet }: { sheet: boolean }) => h('p', { 'data-testid': 'menu-header' }, sheet ? 'in a sheet' : 'anchored') },
      attachTo: document.body,
    })
    await flushPromises()

    const sheet = document.querySelector<HTMLElement>('[data-testid="kit-menu-sheet"]')!
    expect(sheet.querySelector('[data-testid="menu-header"]')!.textContent).toBe('in a sheet')
    expect(sheet.querySelector('[data-testid="clone-menu"]')!.getAttribute('role')).toBe('menu')
  })

  test('when every item is disabled, focus starts on the first, and a tap lists its reasons in the alert', async () => {
    const { menu } = await tapOpen({ items: [
      { label: 'Nothing can be placed here', disabled: true, reasons: ['Main content is full', 'Not allowed here'], reasonsTitle: 'Nothing can be placed here' },
    ] })

    expect(document.activeElement).toBe(item(menu!, 'Nothing can be placed here'))
    item(menu!, 'Nothing can be placed here').click()
    const shown = await shownAlert()

    expect(shown.querySelector(`[id="${shown.getAttribute('aria-labelledby')}"]`)!.textContent!.trim()).toBe('Nothing can be placed here')
    expect([...shown.querySelectorAll('li')].map(entry => entry.textContent!.trim())).toEqual(['Main content is full', 'Not allowed here'])
  })

  test('a focused danger item and a focused item\'s description are at least 4.5:1 on the highlight, in both themes (#660)', async () => {
    const { menu } = await tapOpen({
      items: [
        { label: 'Move', value: 'move', description: 'To another group' },
        { label: 'Delete', value: 'delete', tone: 'danger', description: 'Removes it everywhere' },
      ],
    })

    for (const label of ['Move', 'Delete']) {
      const focused = item(menu!, label)
      focused.focus()
      expect(shownFill(focused)).toBe('menu-highlight')
      expect(failingInk(focused)).toEqual([])
    }
  })

  test('has no axe violations open, and with focus moved', async () => {
    await tapOpen()
    expect(await axeBehindModal(document.body)).toHaveNoViolations()

    await key(document.activeElement!, 'ArrowDown')
    expect(await axeBehindModal(document.body)).toHaveNoViolations()
  })
})

describe('CwaUiMenu wider than a phone (#461)', () => {
  beforeEach(() => onPhone(false))

  test('opens the anchored menu, never a sheet', async () => {
    const { sheet, menu } = await tapOpen()

    expect(sheet).toBeNull()
    expect(menu!.getAttribute('role')).toBe('menu')
  })
})

describe('the split button\'s ⋮ on a phone (#461)', () => {
  beforeEach(() => onPhone())

  test('opens its actions as a bottom sheet, and choosing one emits it from the button and returns focus to ⋮', async () => {
    const wrapper = mount(Button, { props: { label: 'Publish now', variant: 'solid', options: items }, attachTo: document.body })
    const more = wrapper.get<HTMLElement>('[data-testid="button-options"]')

    await more.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const sheet = document.querySelector<HTMLElement>('[data-testid="kit-menu-sheet"]')!
    expect(document.getElementById(sheet.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('More actions')
    item(sheet, 'Clone').click()
    await flushPromises()

    expect(wrapper.emitted('select')).toEqual([[expect.objectContaining({ value: 'clone' })]])
    expect(document.activeElement).toBe(more.element)
  })
})
