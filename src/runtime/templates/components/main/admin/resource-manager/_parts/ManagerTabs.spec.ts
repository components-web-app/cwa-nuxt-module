// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { axe } from '../../../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../../../test/utils/focus-ring'
import ManagerTabs from './ManagerTabs.vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

enableAutoUnmount(afterEach)

const tabs = [
  { name: 'Info', order: 2, fields: [] },
  { name: 'Content', order: 1, fields: ['title', 'body'] },
  { name: 'Ui', order: 3, fields: ['uiClassNames'] },
]

const state = (status: 'error' | 'conflict' | 'saved') => ({ status, waiting: false, slow: false })

describe('ManagerTabs (#459)', () => {
  test('tabs are a named tablist in their order, each a tab controlling the panel, and a tab holding a field to fix carries a badge named in its label', () => {
    const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Rich text settings', fieldStates: { title: state('error'), body: state('conflict'), uiClassNames: state('saved') } } })
    const buttons = wrapper.findAll('button')

    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('Rich text settings')
    expect(buttons.map(button => button.text())).toEqual(['Content', 'Info', 'Ui'])
    expect(buttons.map(button => button.attributes('role'))).toEqual(['tab', 'tab', 'tab'])
    expect(buttons.map(button => button.attributes('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(buttons.map(button => button.attributes('tabindex'))).toEqual(['0', '-1', '-1'])
    expect(buttons.map(button => button.attributes('id'))).toEqual(['bar-tab-1', 'bar-tab-0', 'bar-tab-2'])
    expect(buttons.map(button => button.attributes('aria-controls'))).toEqual(['bar-panel', 'bar-panel', 'bar-panel'])
    expect(buttons[0]!.attributes('aria-pressed')).toBeUndefined()
    expect(buttons.map(button => button.attributes('aria-keyshortcuts'))).toEqual(['F6', undefined, undefined])
    expect(buttons[0]!.attributes('data-badge')).toBe('conflict')
    expect(buttons[0]!.attributes('aria-label')).toBe('Content: 1 conflict to resolve, 1 not saved')
    expect(buttons[2]!.attributes('data-badge')).toBeUndefined()
    expect(buttons[2]!.attributes('aria-label')).toBeUndefined()
  })

  test('selectOriginal selects a tab by its index before ordering, which is how the bar shows a field', async () => {
    const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' } })

    const tabsVm = wrapper.vm as unknown as { selectOriginal: (index: number) => void }
    tabsVm.selectOriginal(2)
    await wrapper.vm.$nextTick()

    expect(wrapper.findAll('button')[2]!.attributes('aria-selected')).toBe('true')
    expect(wrapper.emitted('click')!.at(-1)).toEqual([2])
  })

  test('the fields are listed in the order of the tabs shown, leaving out a disabled tab\'s, so a refused write shows the first tab in that order (#461)', () => {
    const wrapper = mount(ManagerTabs, { props: { tabs: [...tabs, { name: 'Hidden', order: 0, disabled: true, fields: ['secret'] }], idPrefix: 'bar', label: 'Settings' } })

    expect((wrapper.vm as unknown as { fieldsInOrder: () => string[] }).fieldsInOrder()).toEqual(['title', 'body', 'uiClassNames'])
  })

  test('the arrow keys, Home and End select the next, previous, first and last tab, wrapping, and move focus to it', async () => {
    const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' }, attachTo: document.body })
    const buttons = () => wrapper.findAll('button')
    const press = async (key: string) => {
      await (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()
    }
    buttons()[0]!.element.focus()

    const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(arrow)
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(arrow.defaultPrevented).toBe(true)
    expect(buttons()[1]!.attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(buttons()[1]!.element)
    expect(wrapper.emitted('click')!.at(-1)).toEqual([0])

    await press('End')
    expect(document.activeElement).toBe(buttons()[2]!.element)
    await press('ArrowRight')
    expect(document.activeElement).toBe(buttons()[0]!.element)
    await press('ArrowLeft')
    expect(document.activeElement).toBe(buttons()[2]!.element)
    await press('Home')
    expect(document.activeElement).toBe(buttons()[0]!.element)
    expect(buttons().map(button => button.attributes('tabindex'))).toEqual(['0', '-1', '-1'])

    const ctrl = new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(ctrl)
    await wrapper.vm.$nextTick()
    expect(ctrl.defaultPrevented).toBe(false)
    expect(buttons()[0]!.attributes('aria-selected')).toBe('true')
  })

  test('the selected tab is underlined by one sliding indicator inside the scrolling tab row, at the row\'s bottom past its inset, on the bar\'s line; no tab draws its own', () => {
    const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' } })
    const tablist = wrapper.get('[role="tablist"]')
    const indicators = wrapper.findAll('[data-testid="tab-indicator"]')

    expect(indicators).toHaveLength(1)
    expect(indicators[0]!.element.parentElement).toBe(tablist.element)
    expect(tablist.classes()).toEqual(expect.arrayContaining(['cwa:relative', 'cwa:overflow-x-auto']))
    expect(indicators[0]!.classes()).toEqual(expect.arrayContaining(['cwa:absolute', 'cwa:bottom-0', 'cwa:h-0.5', 'cwa:bg-accent']))
    for (const button of wrapper.findAll('button')) {
      expect(button.classes().filter(name => name.startsWith('cwa:after:'))).toEqual([])
    }
  })

  test('while a tab is still loading no tab is listed, and once all have loaded the first in their order is selected, never the one that loaded first', async () => {
    const loading = new Array(3)
    loading[2] = tabs[2]
    const wrapper = mount(ManagerTabs, { props: { tabs: loading, idPrefix: 'bar', label: 'Settings' } })

    expect(wrapper.findAll('button')).toHaveLength(0)
    expect(wrapper.emitted('click')?.flat() ?? []).not.toContain(2)

    await wrapper.setProps({ tabs })

    expect(wrapper.findAll('button').map(button => button.text())).toEqual(['Content', 'Info', 'Ui'])
    expect(wrapper.emitted('click')!.at(-1)).toEqual([1])
  })

  test('has no axe violations', async () => {
    const panel = document.createElement('div')
    panel.id = 'bar-panel'
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', 'bar-tab-1')
    panel.textContent = 'Content'
    const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings', fieldStates: { title: state('error') } }, attachTo: document.body })
    document.body.append(panel)

    expect(await axe(document.body)).toHaveNoViolations()
    wrapper.unmount()
    panel.remove()
  })

  test('each tab draws its focus ring when focused from the keyboard', () => {
    const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' } })

    expect(wrapper.findAll('button').map(button => drawsFocusRing(button.classes()))).toEqual([true, true, true])
  })

  describe('a strip with more tabs than fit (#659)', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    function laidOut(strip: HTMLElement, { scrollLeft = 0 } = {}) {
      Object.defineProperty(strip, 'scrollWidth', { value: 600 })
      Object.defineProperty(strip, 'clientWidth', { value: 300 })
      strip.scrollLeft = scrollLeft
      ;[...strip.querySelectorAll<HTMLElement>('[role="tab"]')].forEach((tab, index) => {
        Object.defineProperty(tab, 'offsetLeft', { value: index * 200 })
        Object.defineProperty(tab, 'offsetWidth', { value: 200 })
      })
      const scrollTo = vi.fn()
      const scrollBy = vi.fn()
      strip.scrollTo = scrollTo as unknown as HTMLElement['scrollTo']
      strip.scrollBy = scrollBy as unknown as HTMLElement['scrollBy']
      strip.dispatchEvent(new Event('scroll'))
      return { scrollTo, scrollBy }
    }

    test('fades and shows an arrow on the side with more tabs, outside the tablist, and the arrow scrolls the strip', async () => {
      const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' }, attachTo: document.body })
      const strip = wrapper.get('[role="tablist"]').element as HTMLElement
      const { scrollBy } = laidOut(strip)
      await wrapper.vm.$nextTick()

      const fades = wrapper.get('.cwa\\:bar-fades')
      expect(fades.attributes('data-overflow-end')).toBe('true')
      expect(fades.attributes('data-overflow-start')).toBeUndefined()
      expect(wrapper.find('[data-testid="scroll-start"]').exists()).toBe(false)
      expect(strip.querySelector('[data-testid="scroll-end"]')).toBeNull()
      await wrapper.get('[data-testid="scroll-end"]').trigger('click')
      expect(scrollBy).toHaveBeenCalledWith({ left: 240, behavior: 'smooth' })
      expect([...strip.children].map(child => child.getAttribute('role') ?? child.getAttribute('data-testid'))).toEqual(['tab', 'tab', 'tab', 'tab-indicator'])
      const panel = document.createElement('div')
      panel.id = 'bar-panel'
      panel.setAttribute('role', 'tabpanel')
      panel.setAttribute('aria-labelledby', 'bar-tab-1')
      document.body.append(panel)
      expect(await axe(document.body)).toHaveNoViolations()
      panel.remove()
    })

    test('the fades stop above the strip\'s bottom line, so the line runs unbroken under the arrow', () => {
      const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' } })
      const css = readFileSync(resolve(import.meta.dirname, '../../../../../assets/cwa.css'), 'utf8')

      expect(wrapper.get('.cwa\\:bar-fades').classes()).toContain('cwa:[--cwa-fade-bottom:1px]')
      expect(css).toMatch(/\.cwa\\:bar-fades::before,\s*\.cwa\\:bar-fades::after\s*\{[^}]*bottom: var\(--cwa-fade-bottom, 0\)/)
    })

    test('a selected tab out of view is scrolled clear of the fade, whichever way the selection moved, and one in view is left alone', async () => {
      const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' }, attachTo: document.body })
      const strip = wrapper.get('[role="tablist"]').element as HTMLElement
      const { scrollTo } = laidOut(strip)
      const exposed = wrapper.vm as unknown as { selectOriginal: (index: number) => void, resetTabs: () => void }

      exposed.selectOriginal(2)
      await wrapper.vm.$nextTick()
      expect(scrollTo).toHaveBeenLastCalledWith({ left: 340, behavior: 'smooth' })

      strip.scrollLeft = 150
      exposed.selectOriginal(0)
      await wrapper.vm.$nextTick()
      expect(scrollTo).toHaveBeenCalledTimes(1)

      strip.scrollLeft = 300
      exposed.resetTabs()
      await wrapper.vm.$nextTick()
      expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' })
      expect(scrollTo).toHaveBeenCalledTimes(2)
    })

    test('under reduced motion the strip jumps to the selected tab', async () => {
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', media: query, addEventListener() {}, removeEventListener() {} })))
      const wrapper = mount(ManagerTabs, { props: { tabs, idPrefix: 'bar', label: 'Settings' }, attachTo: document.body })
      const { scrollTo } = laidOut(wrapper.get('[role="tablist"]').element as HTMLElement)

      ;(wrapper.vm as unknown as { selectOriginal: (index: number) => void }).selectOriginal(2)
      await wrapper.vm.$nextTick()

      expect(scrollTo).toHaveBeenCalledWith({ left: 340, behavior: 'auto' })
    })
  })
})
