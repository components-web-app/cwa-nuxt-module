// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { PopoverContent, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { infoPopover } from './field-looks'
import { popoverOpen } from './open-motion'
import { POPOVER_GAP } from './popover-gap'
import PopoverSurface from './PopoverSurface.vue'

enableAutoUnmount(afterEach)

async function open(surface: Record<string, unknown> = {}) {
  const wrapper = mount(defineComponent({
    setup: () => () => h(PopoverRoot, { open: true }, () => [
      h(PopoverTrigger, { 'aria-label': 'More' }, () => 'ⓘ'),
      h(PopoverSurface, { 'aria-label': 'Details', ...surface }, () => 'Inside'),
    ]),
  }), { attachTo: document.body })
  await flushPromises()
  return wrapper.findComponent(PopoverContent)
}

async function classesOf(surface: Record<string, unknown> = {}) {
  await open(surface)
  return document.querySelector('[aria-label="Details"]')!.className.split(' ')
}

describe('PopoverSurface (#461)', () => {
  test('stands POPOVER_GAP from its trigger and keeps 8px from the window\'s edges, unless told otherwise', async () => {
    expect((await open()).props()).toMatchObject({ sideOffset: POPOVER_GAP, collisionPadding: 8 })
    expect((await open({ sideOffset: 0, side: 'top' })).props()).toMatchObject({ sideOffset: 0, side: 'top', collisionPadding: 8 })
  })

  test('the panel look is the menu surface in the admin font, above the page, opening with the shared motion', async () => {
    expect(await classesOf()).toEqual(expect.arrayContaining(['cwa:admin-font', 'cwa:z-context', 'cwa:bg-surface-menu', 'cwa:text-fg', 'cwa:shadow-popover', 'cwa:outline-transparent', ...popoverOpen.split(' ')]))
  })

  test('the info look is the information popover', async () => {
    expect(await classesOf({ look: 'info' })).toEqual(expect.arrayContaining(infoPopover.split(' ')))
  })

  test('its own look keeps only the admin font, its place above the page and the motion, beside the classes it is given', async () => {
    const classes = await classesOf({ look: 'own', class: 'cwa:bg-surface' })

    expect(classes).toEqual(expect.arrayContaining(['cwa:admin-font', 'cwa:z-context', ...popoverOpen.split(' '), 'cwa:bg-surface']))
    expect(classes).not.toContain('cwa:bg-surface-menu')
  })

  test('stays open when focus lands on the area around its open trigger, and still tells the component using it', async () => {
    const own = vi.fn()
    const content = await open({ onFocusOutside: own })
    const area = document.createElement('div')
    area.append(document.querySelector('[aria-haspopup]')!.cloneNode(true))
    const event = new CustomEvent('focus.outside', { cancelable: true })
    Object.defineProperty(event, 'target', { value: area })

    content.vm.$emit('focusOutside', event)

    expect(event.defaultPrevented).toBe(true)
    expect(own).toHaveBeenCalledWith(event)
  })
})
