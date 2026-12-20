// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'
import ActivityTimeline from './ActivityTimeline.vue'

enableAutoUnmount(afterEach)

const bars = [
  { label: 'Monday', total: 1, failed: 0 },
  { label: 'Tuesday', total: 0, failed: 0 },
  { label: 'Wednesday', total: 20, failed: 15 },
  { label: 'Thursday', total: 2, failed: 2 },
]

const mountTimeline = () => mount(ActivityTimeline, { props: { bars, label: 'Events over time', start: '1 Dec', end: '4 Dec' }, attachTo: document.body })
const buttons = (wrapper: ReturnType<typeof mountTimeline>) => wrapper.findAll('[data-testid="activity-bar"]')

describe('ActivityTimeline', () => {
  test('each bar says its time, how many and how many failed, and a stretch with nothing in it is not a control', async () => {
    const wrapper = mountTimeline()
    expect(buttons(wrapper).map(bar => bar.attributes('aria-label'))).toEqual(['Monday: 1 event', 'Wednesday: 20 events, 15 failed', 'Thursday: 2 events, 2 failed'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('bars are drawn to the busiest one, with failures apart from the rest', () => {
    const wrapper = mountTimeline()
    const height = (bar: number, part: string) => buttons(wrapper)[bar]!.find(`[data-testid="activity-bar-${part}"]`).element as HTMLElement
    expect([height(1, 'failed').style.height, height(1, 'other').style.height]).toEqual(['75%', '25%'])
    expect(height(0, 'other').style.height).toBe('5%')
    expect(buttons(wrapper)[0]!.find('[data-testid="activity-bar-failed"]').exists()).toBe(false)
    expect(buttons(wrapper)[2]!.find('[data-testid="activity-bar-other"]').exists()).toBe(false)
  })

  test('pressing a bar gives its place among all the bars', async () => {
    const wrapper = mountTimeline()
    await buttons(wrapper)[1]!.trigger('click')
    expect(wrapper.emitted('select')).toEqual([[2]])
  })

  test('the chart is one tab stop, at the newest bar, and the arrow keys move between bars over the empty ones', async () => {
    const wrapper = mountTimeline()
    const stops = () => buttons(wrapper).map(bar => bar.attributes('tabindex'))
    expect(stops()).toEqual(['-1', '-1', '0'])
    ;(buttons(wrapper)[2]!.element as HTMLElement).focus()
    await buttons(wrapper)[2]!.trigger('keydown', { key: 'ArrowLeft' })
    await buttons(wrapper)[1]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(buttons(wrapper)[0]!.element)
    expect(stops()).toEqual(['0', '-1', '-1'])
  })

  test('the tab stop moves to a bar that is still there when the bars change', async () => {
    const wrapper = mountTimeline()
    ;(buttons(wrapper)[2]!.element as HTMLElement).focus()
    await wrapper.setProps({ bars: [bars[0]!, bars[1]!] })
    expect(buttons(wrapper).map(bar => bar.attributes('tabindex'))).toEqual(['0'])
  })

  test('a bar draws the keyboard focus ring', () => {
    expect(drawsFocusRing(buttons(mountTimeline())[0]!.classes())).toBe(true)
  })
})
