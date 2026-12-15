// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { onPhone } from '../../../../../../test/utils/sheet-media'
import { useSheetOrPopover } from './sheet-or-popover'

function elements() {
  const anchor = document.createElement('div')
  const input = document.createElement('input')
  const toggle = document.createElement('button')
  const outside = document.createElement('button')
  anchor.append(input, toggle)
  document.body.append(anchor, outside)
  return { anchor, input, toggle, outside }
}

function controller(canOpen?: () => boolean) {
  const els = elements()
  const control = useSheetOrPopover({ id: 'field', anchor: () => els.anchor, fallback: () => els.toggle, canOpen })
  return { ...els, control }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('useSheetOrPopover', () => {
  test('on a wide screen opening shows the anchored popover and never the sheet', () => {
    onPhone(false)
    const { control } = controller()
    control.setOpen(true)
    expect(control.open.value).toBe(true)
    expect(control.sheetOpen.value).toBe(false)
    expect(control.anyOpen.value).toBe(true)
    expect(control.sheetControls.value).toEqual({})
    control.setOpen(false)
    expect(control.anyOpen.value).toBe(false)
  })

  test('on a phone opening shows the sheet, names it as controlled and returns focus to the focused element inside the anchor', () => {
    onPhone()
    const { control, input } = controller()
    input.focus()
    control.setOpen(true)
    expect(control.open.value).toBe(false)
    expect(control.sheetOpen.value).toBe(true)
    expect(control.anyOpen.value).toBe(true)
    expect(control.returnTo.value).toBe(input)
    expect(control.sheetControls.value).toEqual({ 'aria-expanded': 'true', 'aria-controls': 'field-sheet' })
  })

  test('on a phone with focus outside the anchor focus returns to the fallback', () => {
    onPhone()
    const { control, outside, toggle } = controller()
    outside.focus()
    control.setOpen(true)
    expect(control.returnTo.value).toBe(toggle)
  })

  test.each([true, false])('nothing opens while it cannot open (phone: %s)', (phone) => {
    onPhone(phone)
    const { control } = controller(() => false)
    control.setOpen(true)
    expect(control.anyOpen.value).toBe(false)
  })

  test('close shuts the popover and the sheet', () => {
    onPhone(false)
    const { control } = controller()
    control.setOpen(true)
    control.sheetOpen.value = true
    control.close()
    expect(control.open.value).toBe(false)
    expect(control.sheetOpen.value).toBe(false)
  })

  test.each([[true, true], [false, false]])('a press on the anchor keeps the field\'s focus only on a phone (phone: %s)', (phone, prevented) => {
    onPhone(phone)
    const { control } = controller()
    const press = new MouseEvent('mousedown', { cancelable: true })
    control.onAnchorMousedown(press)
    expect(press.defaultPrevented).toBe(prevented)
  })
})
