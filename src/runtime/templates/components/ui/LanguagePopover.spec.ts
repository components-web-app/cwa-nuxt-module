// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../test/utils/axe'
import LanguagePopover from './LanguagePopover.vue'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.restoreAllMocks()
})

async function openPopover(props: Record<string, unknown> = {}) {
  const onApply = vi.fn()
  const onRemove = vi.fn()
  const onUpdateOpen = vi.fn()
  const wrapper = mount(LanguagePopover, {
    props: { 'open': true, 'at': { x: 200, y: 120 }, onApply, onRemove, 'onUpdate:open': onUpdateOpen, ...props },
    attachTo: document.body,
  })
  await flushPromises()
  const panel = document.querySelector<HTMLElement>('[data-testid="language-popover"]')!
  const search = panel.querySelector<HTMLInputElement>('[data-testid="combobox-input"]')!
  const button = (name: string) => [...panel.querySelectorAll<HTMLButtonElement>('button')].find(candidate => candidate.textContent?.trim() === name)
  const options = () => [...panel.querySelectorAll<HTMLElement>('[role="option"]')].map(option => option.querySelector('[id$="-name"]')!.textContent!.trim())
  const direction = () => panel.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], [data-state="on"]')?.textContent?.trim()
  return { wrapper, panel, search, button, options, direction, onApply, onRemove, onUpdateOpen }
}

async function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

async function choose(panel: HTMLElement, name: string) {
  const option = [...panel.querySelectorAll<HTMLElement>('[role="option"]')].find(candidate => candidate.querySelector('[id$="-name"]')!.textContent!.trim() === name)!
  option.click()
  await flushPromises()
}

function applyDisabled(button: HTMLButtonElement) {
  return button.disabled || button.getAttribute('aria-disabled') === 'true'
}

describe('CwaUiLanguagePopover: marking a passage\'s language (#728)', () => {
  test('is a dialog named Language, with focus starting in the search field', async () => {
    const { panel, search } = await openPopover()

    expect(panel.getAttribute('role')).toBe('dialog')
    expect(panel.getAttribute('aria-label')).toBe('Language')
    expect(document.activeElement).toBe(search)
  })

  test('searching "fren" offers the French entries by name with their codes, from Intl, never a shipped name list', async () => {
    const { search, options } = await openPopover()
    await type(search, 'fren')

    expect(options()).toEqual(expect.arrayContaining(['French · fr', 'French (Canada) · fr-CA']))
    expect(options().filter(option => option.includes('French')).every(option => / · fr(-|$)/.test(option))).toBe(true)
    expect(options()).not.toContain('German · de')
  })

  test('searching by code finds the language too', async () => {
    const { search, options } = await openPopover()
    await type(search, 'fr-ca')

    expect(options()).toContain('French (Canada) · fr-CA')
  })

  test('choosing Arabic sets the direction to Right to left, and choosing French sets it back to Auto', async () => {
    const { panel, search, direction } = await openPopover()
    await type(search, 'arab')
    await choose(panel, 'Arabic · ar')
    expect(direction()).toBe('Right to left')

    await type(search, 'french')
    await choose(panel, 'French · fr')
    expect(direction()).toBe('Auto')
  })

  test('a browser whose Intl cannot say a language\'s direction still sets Right to left for Hebrew', async () => {
    const Locale = Intl.Locale
    vi.spyOn(Intl, 'Locale').mockImplementation(function (this: unknown, tag: string) {
      return { baseName: new Locale(tag).baseName }
    } as never)
    const { panel, search, direction } = await openPopover()
    await type(search, 'hebr')
    await choose(panel, 'Hebrew · he')

    expect(direction()).toBe('Right to left')
  })

  test('a typed tag that passes the API\'s rule is offered, so any language can be marked', async () => {
    const { panel, search, button, onApply } = await openPopover()
    await type(search, 'gsw-CH')

    const offered = [...panel.querySelectorAll<HTMLElement>('[role="option"]')].map(option => option.dataset.value)
    expect(offered).toContain('gsw-CH')
    await choose(panel, [...panel.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.dataset.value === 'gsw-CH')!.querySelector('[id$="-name"]')!.textContent!.trim())
    button('Apply')!.click()
    await flushPromises()
    expect(onApply).toHaveBeenCalledWith({ lang: 'gsw-CH' })
  })

  test('a typed tag that passes the API\'s rule but that Intl cannot read, such as fren, is still offered and applied by its code', async () => {
    const { panel, search, button, direction, onApply } = await openPopover()
    await type(search, 'fren')
    await choose(panel, 'fren')

    expect(direction()).toBe('Auto')
    button('Apply')!.click()
    await flushPromises()
    expect(onApply).toHaveBeenCalledWith({ lang: 'fren' })
  })

  test('a typed tag that breaks the API\'s rule (en_GB) shows a message, is never offered and cannot be applied', async () => {
    const { panel, search, button, onApply } = await openPopover({ lang: 'fr' })
    await type(search, 'en_GB')

    expect(panel.textContent).toContain('en_GB isn’t a language tag')
    expect([...panel.querySelectorAll<HTMLElement>('[role="option"]')].map(option => option.dataset.value)).not.toContain('en_GB')
    expect(applyDisabled(button('Apply')!)).toBe(true)
    button('Apply')!.click()
    await flushPromises()
    expect(onApply).not.toHaveBeenCalled()
  })

  test('Apply sends the language and its direction, and closes', async () => {
    const { panel, search, button, onApply, onUpdateOpen } = await openPopover()
    await type(search, 'arab')
    await choose(panel, 'Arabic · ar')

    button('Apply')!.click()
    await flushPromises()

    expect(onApply).toHaveBeenCalledWith({ lang: 'ar', dir: 'rtl' })
    expect(onUpdateOpen).toHaveBeenCalledWith(false)
  })

  test('Auto sends no direction, so the passage keeps the direction around it', async () => {
    const { panel, search, button, onApply } = await openPopover()
    await type(search, 'french')
    await choose(panel, 'French · fr')

    button('Apply')!.click()
    await flushPromises()

    expect(onApply).toHaveBeenCalledWith({ lang: 'fr' })
  })

  test('a direction the author picks wins over the one the language suggests', async () => {
    const { panel, search, button, onApply } = await openPopover()
    await type(search, 'french')
    await choose(panel, 'French · fr')
    ;[...panel.querySelectorAll<HTMLButtonElement>('button')].find(candidate => candidate.textContent?.trim() === 'Left to right')!.click()
    await flushPromises()

    button('Apply')!.click()
    await flushPromises()

    expect(onApply).toHaveBeenCalledWith({ lang: 'fr', dir: 'ltr' })
  })

  test('Apply is disabled until a language is chosen', async () => {
    const { button, onApply } = await openPopover()

    expect(applyDisabled(button('Apply')!)).toBe(true)
    button('Apply')!.click()
    await flushPromises()
    expect(onApply).not.toHaveBeenCalled()
  })

  test('opens on the passage\'s current language and direction', async () => {
    const { panel, direction, button, onApply } = await openPopover({ lang: 'he', dir: 'rtl' })

    expect(panel.querySelector('[data-testid="language-chosen"]')!.textContent).toContain('Hebrew · he')
    expect(direction()).toBe('Right to left')
    button('Apply')!.click()
    await flushPromises()
    expect(onApply).toHaveBeenCalledWith({ lang: 'he', dir: 'rtl' })
  })

  test('Remove language is offered only for text that already has a language, and emits remove', async () => {
    const without = await openPopover()
    expect(without.button('Remove language')).toBeUndefined()
    without.wrapper.unmount()
    document.body.innerHTML = ''

    const { button, onRemove, onUpdateOpen } = await openPopover({ lang: 'fr' })
    button('Remove language')!.click()
    await flushPromises()
    expect(onRemove).toHaveBeenCalled()
    expect(onUpdateOpen).toHaveBeenCalledWith(false)
  })

  test('reopening starts again from the passage\'s language, dropping a choice that was never applied', async () => {
    const { wrapper, panel, search, direction } = await openPopover({ lang: 'fr' })
    await type(search, 'arab')
    await choose(panel, 'Arabic · ar')

    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()

    const reopened = document.querySelector<HTMLElement>('[data-testid="language-popover"]')!
    expect(reopened.querySelector('[data-testid="language-chosen"]')!.textContent).toContain('French · fr')
    expect(reopened.querySelector<HTMLInputElement>('[data-testid="combobox-input"]')!.value).toBe('')
    expect(direction()).toBe('Auto')
  })

  test('a press on the element it is anchored to leaves it open, so that element\'s click can close it; a press elsewhere closes it', async () => {
    const trigger = document.createElement('button')
    trigger.append(document.createElement('span'))
    document.body.append(trigger)
    const { onUpdateOpen } = await openPopover({ at: trigger })
    await new Promise(resolve => setTimeout(resolve))

    trigger.firstElementChild!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    await flushPromises()
    expect(onUpdateOpen).not.toHaveBeenCalled()

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    await flushPromises()
    expect(onUpdateOpen).toHaveBeenCalledWith(false)
    trigger.remove()
  })

  test('Escape cancels, closing it without applying or removing anything', async () => {
    const { panel, onApply, onRemove, onUpdateOpen } = await openPopover({ lang: 'fr' })

    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flushPromises()

    expect(onUpdateOpen).toHaveBeenCalledWith(false)
    expect(onApply).not.toHaveBeenCalled()
    expect(onRemove).not.toHaveBeenCalled()
  })

  test('Cancel closes it without applying or removing anything', async () => {
    const { panel, search, button, onApply, onRemove, onUpdateOpen } = await openPopover({ lang: 'fr' })
    await type(search, 'arab')
    await choose(panel, 'Arabic · ar')

    button('Cancel')!.click()
    await flushPromises()

    expect(onUpdateOpen).toHaveBeenCalledWith(false)
    expect(onApply).not.toHaveBeenCalled()
    expect(onRemove).not.toHaveBeenCalled()
  })

  test('has no axe violations, with a language chosen and with a broken tag typed', async () => {
    const { panel, search } = await openPopover({ lang: 'fr-CA' })
    expect(await axe(panel)).toHaveNoViolations()

    await type(search, 'en_GB')
    expect(await axe(panel)).toHaveNoViolations()
  })
})
