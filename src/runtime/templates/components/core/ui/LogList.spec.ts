// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { axe } from '../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'
import LogList from './LogList.vue'

enableAutoUnmount(afterEach)

const days = [
  { label: 'Sunday 20 December 2026', lines: [
    { key: 'b', time: '16:39:00', title: 'Sign-in failed', text: 'Not signed in · for priya', end: '203.0.113.77', count: 14, failed: true, raw: 'raw b' },
    { key: 'a', time: '15:45:00', title: 'Signed in', text: 'Sam', end: '198.51.100.14', count: 1, raw: 'raw a' },
  ] },
  { label: 'Saturday 19 December 2026', lines: [{ key: 'z', time: '09:00:00', title: 'Signed out', raw: 'raw z' }] },
]

function mountList(props: Record<string, unknown> = {}) {
  const wrapper = mount(LogList, {
    props: { 'label': 'Security events', days, 'onUpdate:opened': (opened?: string) => wrapper.setProps({ opened }), ...props },
    slots: { detail: ({ line }: { line: { key: string } }) => `Detail of ${line.key}` },
    attachTo: document.body,
  })
  return wrapper
}

const lines = (wrapper: ReturnType<typeof mountList>) => wrapper.findAll('[data-testid="log-list-line"]')

describe('LogList', () => {
  test('lists each day\'s lines under that day\'s name', async () => {
    const wrapper = mountList()
    const lists = wrapper.findAll('ul')
    expect(lists.map(list => [document.getElementById(list.attributes('aria-labelledby')!)!.textContent!.trim(), list.findAll('li').length])).toEqual([['Sunday 20 December 2026', 2], ['Saturday 19 December 2026', 1]])
    expect(wrapper.get('[data-log-list]').attributes('aria-label')).toBe('Security events')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a failure has a cross and says Failed as well as being red, and nothing else is coloured', () => {
    const [failed, worked] = lines(mountList())
    expect(failed!.find('[data-testid="log-list-failed"]').exists()).toBe(true)
    expect(failed!.text()).toContain('Failed: ')
    expect(failed!.html()).toContain('cwa:text-danger-fg')
    expect(worked!.find('[data-testid="log-list-failed"]').exists()).toBe(false)
    expect(worked!.text()).not.toContain('Failed')
    expect(worked!.findAll('span.cwa\\:font-semibold.cwa\\:text-danger-fg')).toHaveLength(0)
  })

  test('a folded line says how many times, and a single one says nothing', () => {
    const wrapper = mountList()
    expect(wrapper.findAll('[data-testid="log-list-count"]').map(count => count.text())).toEqual(['×1414 times'])
  })

  test('a line opens its detail below it and keeps the focus, and pressing it again closes it', async () => {
    const wrapper = mountList()
    const line = lines(wrapper)[0]!
    ;(line.element as HTMLElement).focus()
    await line.trigger('click')
    const detail = wrapper.get('[data-testid="log-list-detail"]')
    expect(detail.text()).toBe('Detail of b')
    expect(line.attributes('aria-expanded')).toBe('true')
    expect(line.attributes('aria-controls')).toBe(detail.attributes('id'))
    expect(document.activeElement).toBe(line.element)
    expect(await axe(document.body)).toHaveNoViolations()
    await line.trigger('click')
    expect(wrapper.find('[data-testid="log-list-detail"]').exists()).toBe(false)
    expect(line.attributes('aria-expanded')).toBe('false')
  })

  test('Escape in an open detail closes it and gives its line the focus, unless something inside used the key', async () => {
    const wrapper = mount(LogList, { props: { 'label': 'Security events', days, 'opened': 'a', 'onUpdate:opened': (opened?: string) => wrapper.setProps({ opened }) }, slots: { detail: '<button data-inside>Inside</button>' }, attachTo: document.body })
    const inside = wrapper.get('[data-inside]')
    inside.element.addEventListener('keydown', event => event.preventDefault(), { once: true })
    await inside.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[data-inside]').exists()).toBe(true)
    await inside.trigger('keydown', { key: 'Escape' })
    await nextTick()
    expect(wrapper.find('[data-inside]').exists()).toBe(false)
    expect(document.activeElement).toBe(lines(wrapper as never)[1]!.element)
  })

  test('opening another line closes the one before', async () => {
    const wrapper = mountList()
    await lines(wrapper)[0]!.trigger('click')
    await lines(wrapper)[2]!.trigger('click')
    expect(wrapper.findAll('[data-testid="log-list-detail"]').map(detail => detail.text())).toEqual(['Detail of z'])
  })

  test('the up and down arrows move between lines, across days, and stop at the ends', async () => {
    const wrapper = mountList()
    const all = lines(wrapper)
    ;(all[1]!.element as HTMLElement).focus()
    await all[1]!.trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(all[2]!.element)
    await all[2]!.trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(all[2]!.element)
    await all[2]!.trigger('keydown', { key: 'ArrowUp' })
    await all[1]!.trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(all[0]!.element)
  })

  test('raw shows each line\'s own text alone, and still opens it', async () => {
    const wrapper = mountList({ raw: true })
    expect(lines(wrapper).map(line => line.text())).toEqual(['raw b', 'raw a', 'raw z'])
    await lines(wrapper)[1]!.trigger('click')
    expect(wrapper.get('[data-testid="log-list-detail"]').text()).toBe('Detail of a')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('loading, empty and failed each say so, and Retry asks again', async () => {
    const wrapper = mountList({ days: undefined })
    expect(wrapper.get('[role="status"]').text()).toBe('Loading Security events')
    expect(wrapper.find('[data-testid="log-list-loading"]').exists()).toBe(true)
    await wrapper.setProps({ days: [], empty: 'Nothing yet.' })
    expect(wrapper.get('[data-testid="log-list-empty"]').text()).toBe('Nothing yet.')
    await wrapper.setProps({ days: undefined, failed: 'It failed.' })
    expect(wrapper.find('[data-testid="log-list-loading"]').exists()).toBe(false)
    const retry = wrapper.get('[data-testid="log-list-retry"]')
    ;(retry.element as HTMLElement).focus()
    await retry.trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
    await wrapper.setProps({ days, failed: undefined })
    await nextTick()
    expect(document.activeElement).toBe(wrapper.get('[data-log-list]').element)
  })

  test('a line draws the keyboard focus ring', () => {
    expect(drawsFocusRing(lines(mountList())[0]!.classes())).toBe(true)
  })
})
