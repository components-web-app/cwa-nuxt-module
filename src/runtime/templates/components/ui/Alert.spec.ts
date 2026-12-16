// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'
import Alert from './Alert.vue'

enableAutoUnmount(afterEach)

describe('CwaUiAlert (#461)', () => {
  test.each([
    ['danger', 'error', 'cwa:border-danger-fg'],
    ['warning', 'conflict', 'cwa:border-warning'],
  ] as const)('a %s alert is a group named by its title, with a %s glyph and a 3px tone edge', async (tone, glyph, edge) => {
    const wrapper = mount(Alert, { props: { tone, title: 'This page wasn\'t saved.' }, slots: { default: 'Details' }, attachTo: document.body })

    expect(wrapper.attributes('role')).toBe('group')
    expect(document.getElementById(wrapper.attributes('aria-labelledby')!)?.textContent?.trim()).toBe('This page wasn\'t saved.')
    expect(wrapper.find(`[data-glyph="${glyph}"]`).exists()).toBe(true)
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['cwa:border-s-3', edge]))
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an info alert has the route recommendation\'s look: an accent edge and tint, and an accent info glyph', () => {
    const wrapper = mount(Alert, { props: { title: 'Note' } })

    expect(wrapper.classes()).toEqual(expect.arrayContaining(['cwa:border-s-3', 'cwa:border-accent-fg', 'cwa:bg-[color-mix(in_srgb,var(--cwa-color-accent-fg)_10%,var(--cwa-color-surface))]']))
    expect(wrapper.classes()).not.toContain('cwa:bg-field')
    expect(wrapper.get('[data-glyph="info"]').classes()).toContain('cwa:text-accent-fg')
    expect(wrapper.get('[data-glyph="info"]').classes()).not.toContain('cwa:text-fg-muted')
  })

  test('can take focus, for a failed Save', () => {
    const wrapper = mount(Alert, { props: { tone: 'danger', title: 'Not saved' }, attachTo: document.body })

    ;(wrapper.vm as unknown as { focus: () => void }).focus()

    expect(document.activeElement).toBe(wrapper.element)
  })

  test('the focused alert draws its focus ring', () => {
    expect(drawsFocusRing(mount(Alert, { props: { tone: 'danger', title: 'Not saved' } }).classes())).toBe(true)
  })
})
