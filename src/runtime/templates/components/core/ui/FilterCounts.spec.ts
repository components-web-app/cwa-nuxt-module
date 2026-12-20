// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'
import FilterCounts from './FilterCounts.vue'

enableAutoUnmount(afterEach)

const options = Array.from({ length: 8 }, (_, index) => ({ value: `v${index}`, label: `Value ${index}`, count: 8 - index }))

function mountCounts(on?: string) {
  return mount(FilterCounts, {
    props: { groups: [{ key: 'event', label: 'What', options: options.map(option => ({ ...option, on: option.value === on })) }, { key: 'ip', label: 'IP address', mono: true, options: [{ value: '::1', label: '::1' }] }] },
    attachTo: document.body,
  })
}

const values = (wrapper: ReturnType<typeof mountCounts>) => wrapper.findAll('[data-testid="filter-counts-event"] [data-testid="filter-counts-value"]')

describe('FilterCounts', () => {
  test('each group is named and its values say how many they have, and are pressed or not', async () => {
    const wrapper = mountCounts('v1')
    expect(wrapper.findAll('[role="group"]').map(group => document.getElementById(group.attributes('aria-labelledby')!)!.textContent!.trim())).toEqual(['What', 'IP address'])
    expect(values(wrapper)[0]!.text()).toBe('Value 08 events')
    expect(values(wrapper).map(value => value.attributes('aria-pressed')).slice(0, 2)).toEqual(['false', 'true'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a long list starts short and opens in full, and a chosen value is never among those left out', async () => {
    const wrapper = mountCounts('v7')
    expect(values(wrapper).map(value => value.text())).toHaveLength(7)
    expect(values(wrapper).at(-1)!.text()).toContain('Value 7')
    const more = wrapper.get('[data-testid="filter-counts-more"]')
    expect(more.text()).toBe('Show all 8 in What')
    await more.trigger('click')
    expect(values(wrapper)).toHaveLength(8)
    expect(more.attributes('aria-expanded')).toBe('true')
    await more.trigger('click')
    expect(values(wrapper)).toHaveLength(7)
    expect(wrapper.findAll('[data-testid="filter-counts-more"]')).toHaveLength(1)
  })

  test('pressing a value gives its group and value', async () => {
    const wrapper = mountCounts()
    await values(wrapper)[2]!.trigger('click')
    expect(wrapper.emitted('toggle')).toEqual([['event', 'v2']])
  })

  test('a value draws the keyboard focus ring', () => {
    expect(drawsFocusRing(values(mountCounts())[0]!.classes())).toBe(true)
  })
})
