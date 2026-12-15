// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { parse } from 'vue/compiler-sfc'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { axe } from '../../../../../../test/utils/axe'
import SpinnerTick from './SpinnerTick.vue'

const css = parse(readFileSync(resolve(import.meta.dirname, 'SpinnerTick.vue'), 'utf8')).descriptor.styles[0]!.content
const tokens = ':root { --cwa-color-orange: orange; --cwa-color-green: green; }'
const appCss = `
  circle, .circle { stroke: lime; stroke-width: 12; animation: spin 1s infinite; }
  polyline, .tick { stroke: red; opacity: 0.5; }
  .tick { stroke-dasharray: 24; }
`

function shown(props: { isLoading: boolean, isPending?: boolean }) {
  const wrapper = mount(SpinnerTick, { props, attachTo: document.body })
  const read = (tag: string, property: string) => getComputedStyle(wrapper.get(tag).element).getPropertyValue(property)
  return {
    wrapper,
    circle: (property: string) => read('circle', property),
    tick: (property: string) => read('polyline', property),
  }
}

describe('SpinnerTick beside an app\'s own circle and tick styles (#444)', () => {
  const styles: HTMLStyleElement[] = []

  beforeEach(() => {
    for (const content of [tokens, css, appCss]) {
      const style = document.createElement('style')
      style.textContent = content
      document.head.append(style)
      styles.push(style)
    }
  })

  afterEach(() => {
    styles.splice(0).forEach(style => style.remove())
    document.body.innerHTML = ''
  })

  test('ready after quick state changes is the whole green tick, with no circle drawn, spinning or fading its stroke', async () => {
    const { wrapper, circle, tick } = shown({ isLoading: true })
    await wrapper.setProps({ isPending: true })
    await wrapper.setProps({ isPending: false })
    await wrapper.setProps({ isLoading: false })
    await wrapper.setProps({ isLoading: true })
    await wrapper.setProps({ isLoading: false })

    expect(circle('stroke')).toBe('none')
    expect(circle('stroke-width')).toBe('0')
    expect(circle('animation')).toBe('none')
    expect(circle('transition')).toBe('fill 1s')
    expect(circle('fill')).toBe('transparent')
    expect(tick('stroke')).toBe('green')
    expect(tick('opacity')).toBe('1')
    expect(tick('stroke-dasharray')).toBe('')
  })

  test.each([
    [{ isLoading: true }, 'transparent', 'cwa-spinner-tick-spin'],
    [{ isLoading: false, isPending: true }, 'orange', 'cwa-spinner-tick-pulse'],
  ])('%o is an orange circle with the module\'s own animation and no tick', (props, fill, animation) => {
    const { circle, tick } = shown(props)

    expect(circle('stroke')).toBe('orange')
    expect(circle('fill')).toBe(fill)
    expect(circle('animation')).toContain(animation)
    expect(css).toContain(`@keyframes ${animation} {`)
    expect(tick('opacity')).toBe('0')
  })
})

describe('SpinnerTick for assistive technology (#664)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  test.each([
    { isLoading: true },
    { isLoading: false, isPending: true },
    { isLoading: false },
  ])('%o is hidden, as the bar\'s live region announces saves, and has no axe violations', async (props) => {
    const wrapper = mount(SpinnerTick, { props, attachTo: document.body })
    const svg = wrapper.get('svg')

    expect(svg.attributes('aria-hidden')).toBe('true')
    expect(svg.attributes('role')).toBeUndefined()
    expect(await axe(wrapper.element as HTMLElement, { rules: { region: { enabled: false } } })).toHaveNoViolations()
  })
})
