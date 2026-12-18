// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { axe } from '../../../../../../test/utils/axe'
import { contrastRatio, resolveKitColour } from '../../../../../tailwind/kit-tokens'
import TabStrip from './TabStrip.vue'

enableAutoUnmount(afterEach)

const tabs = [{ label: 'General', key: 'general' }, { label: 'SEO', key: 'seo' }, { label: 'Security log', key: 'security' }]

async function strip(wide: boolean, selected = 'general') {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: wide && query.includes('48rem'), media: query, addEventListener() {}, removeEventListener() {} }))
  const current = ref(selected)
  const wrapper = mount(defineComponent(() => () => h('div', [
    h(TabStrip, { 'id': 't', tabs, 'modelValue': current.value, 'onUpdate:modelValue': (key?: string) => { current.value = key! } }),
    ...tabs.map(({ key }) => h('div', { 'id': `t-${key}-panel`, 'role': 'tabpanel', 'aria-labelledby': `t-${key}` })),
  ])), { attachTo: document.body })
  await nextTick()
  return { wrapper, current, list: wrapper.get('[role="tablist"]') }
}

const press = async (wrapper: Awaited<ReturnType<typeof strip>>['wrapper'], key: string) => {
  await wrapper.get('[aria-selected="true"]').trigger('keydown', { key })
  await nextTick()
}

describe('TabStrip', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('on a wide screen it is a column beside the content: Up and Down move through it, Left and Right do nothing', async () => {
    const { wrapper, current, list } = await strip(true)

    expect(list.attributes('aria-orientation')).toBe('vertical')
    await press(wrapper, 'ArrowRight')
    expect(current.value).toBe('general')
    await press(wrapper, 'ArrowDown')
    expect(current.value).toBe('seo')
    expect(document.activeElement!.textContent!.trim()).toBe('SEO')
    await press(wrapper, 'ArrowUp')
    expect(current.value).toBe('general')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('on a narrow screen it is a row: Left and Right move through it, Up and Down are left to scroll the page', async () => {
    const { wrapper, current, list } = await strip(false)

    expect(list.attributes('aria-orientation')).toBe('horizontal')
    await press(wrapper, 'ArrowDown')
    expect(current.value).toBe('general')
    await press(wrapper, 'ArrowRight')
    expect(current.value).toBe('seo')
    expect(await axe(document.body.innerHTML)).toHaveNoViolations()
  })

  test('the selected item is marked by a white edge in the column, on the selected item alone, and by the one sliding line in the row', async () => {
    const column = await strip(true, 'seo')
    const marked = column.wrapper.findAll('[role="tab"]').filter(tab => tab.classes().some(name => name.includes('inset_3px_0_0_var(--cwa-color-fg)')))
    expect(marked.map(tab => tab.text())).toEqual(['SEO'])
    expect(column.wrapper.find('[data-testid="tab-indicator"]').exists()).toBe(false)
    for (const theme of ['dark', 'light'] as const) {
      expect(contrastRatio(resolveKitColour('fg', theme), resolveKitColour('field', theme))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(resolveKitColour('fg-muted', theme), resolveKitColour('surface-raised', theme))).toBeGreaterThanOrEqual(4.5)
    }
    column.wrapper.unmount()

    const row = await strip(false, 'seo')
    const indicators = row.wrapper.findAll('[data-testid="tab-indicator"]')
    expect(indicators).toHaveLength(1)
    expect(indicators[0]!.element.parentElement).toBe(row.list.element)
    expect(row.list.classes()).toEqual(expect.arrayContaining(['cwa:relative', 'cwa:overflow-x-auto']))
  })

  test('the server, which cannot know the width, draws what a wide browser hydrates, so nothing is redrawn', async () => {
    const page = () => h(TabStrip, { id: 't', tabs, modelValue: 'seo' })
    vi.stubGlobal('matchMedia', undefined)
    const html = await renderToString(createSSRApp({ render: page }))
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('48rem'), media: query, addEventListener() {}, removeEventListener() {} }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    const root = document.createElement('div')
    root.innerHTML = html
    document.body.append(root)
    const app = createSSRApp({ render: page })
    app.mount(root)
    expect([...warn.mock.calls, ...error.mock.calls].flat().filter(line => String(line).includes('ydration'))).toEqual([])
    await nextTick()
    expect(root.querySelector('[role="tablist"]')!.getAttribute('aria-orientation')).toBe('vertical')
    app.unmount()
    root.remove()
  })

  test('a tab opened by its address is scrolled into view in the row, as is the next one picked, and never in the column', async () => {
    const scrollTo = vi.fn()
    vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation(scrollTo)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return tabs.findIndex(({ key }) => key === this.dataset.tab) * 200
    })

    const { current } = await strip(false, 'security')
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 260 }))
    current.value = 'seo'
    await nextTick()
    expect(scrollTo).toHaveBeenCalledTimes(2)

    await strip(true, 'security')
    expect(scrollTo).toHaveBeenCalledTimes(2)
  })
})
