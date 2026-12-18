// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetLocalTimeZone } from '@internationalized/date'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'
import PeriodPicker from './PeriodPicker.vue'

enableAutoUnmount(afterEach)

const originalTz = process.env.TZ

async function mountPicker(props: Record<string, unknown> = {}) {
  const wrapper = mount(PeriodPicker, { props: { label: 'Report dates', ...props }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

type Picker = Awaited<ReturnType<typeof mountPicker>>

const part = (wrapper: Picker, name: string) => wrapper.get(`[data-testid="period-${name}"]`)
const shown = (wrapper: Picker) => part(wrapper, 'value').text()
const value = (wrapper: Picker) => wrapper.emitted('update:modelValue')?.at(-1)?.[0]
const inPage = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)]

async function choose(wrapper: Picker, unit: string) {
  await wrapper.findAll('button').find(button => button.text() === unit)!.trigger('click')
}

async function open(wrapper: Picker) {
  await part(wrapper, 'trigger').trigger('click')
  await flushPromises()
}

describe('CwaUiPeriodPicker', () => {
  beforeEach(() => {
    process.env.TZ = 'America/Los_Angeles'
    resetLocalTimeZone()
    vi.useFakeTimers({ now: new Date('2026-12-18T12:00:00Z'), toFake: ['Date'] })
  })

  afterEach(() => {
    process.env.TZ = originalTz
    resetLocalTimeZone()
    vi.useRealTimers()
  })

  test('starts on this month, or the unit asked for, and keeps a period it is given', async () => {
    const month = await mountPicker()
    expect([shown(month), value(month)]).toEqual(['December 2026', { unit: 'month', from: '2026-12-01', to: '2026-12-31' }])
    expect(shown(await mountPicker({ initial: 'year' }))).toBe('2026')
    const given = await mountPicker({ modelValue: { unit: 'month', from: '2026-03-01', to: '2026-03-31' } })
    expect(shown(given)).toBe('March 2026')
    expect(given.emitted('update:modelValue')).toBeUndefined()
  })

  test('Day, Week, Month, Quarter and Year change the dates and the label, with the chosen one pressed', async () => {
    const wrapper = await mountPicker()
    await choose(wrapper, 'Day')
    expect([shown(wrapper), value(wrapper)]).toEqual(['18 Dec 2026', { unit: 'day', from: '2026-12-18', to: '2026-12-18' }])
    await choose(wrapper, 'Week')
    expect(value(wrapper)).toEqual({ unit: 'week', from: '2026-12-14', to: '2026-12-20' })
    await choose(wrapper, 'Quarter')
    expect([shown(wrapper), value(wrapper)]).toEqual(['Q4 2026', { unit: 'quarter', from: '2026-10-01', to: '2026-12-31' }])
    await choose(wrapper, 'Year')
    expect(shown(wrapper)).toBe('2026')
    expect(wrapper.findAll('button').find(button => button.text() === 'Year')!.attributes('data-state')).toBe('on')
  })

  test('the arrows move by one of what is chosen, and Next does nothing once the next one is in the future', async () => {
    const wrapper = await mountPicker()
    expect(part(wrapper, 'next').attributes('aria-disabled')).toBe('true')
    await part(wrapper, 'next').trigger('click')
    expect(shown(wrapper)).toBe('December 2026')

    await part(wrapper, 'previous').trigger('click')
    expect(shown(wrapper)).toBe('November 2026')
    expect(part(wrapper, 'next').attributes('aria-disabled')).toBeUndefined()
    await part(wrapper, 'next').trigger('click')
    expect(shown(wrapper)).toBe('December 2026')
    expect([part(wrapper, 'previous').attributes('aria-label'), part(wrapper, 'next').attributes('aria-label')]).toEqual(['Previous month', 'Next month'])
  })

  test('the middle opens the quick choices beside a calendar; choosing one applies it, closes and marks it next time', async () => {
    const wrapper = await mountPicker()
    await open(wrapper)
    expect(inPage('[data-testid="period-preset"]').map(button => button.textContent!.trim())).toEqual(['Today', 'Last 7 days', 'This month', 'Last month', 'This year'])
    expect(inPage('[data-testid="period-popover"] [data-date]').length).toBeGreaterThan(27)

    inPage('[data-testid="period-preset"]')[1]!.click()
    await flushPromises()
    expect(value(wrapper)).toEqual({ unit: 'custom', from: '2026-12-12', to: '2026-12-18' })
    expect(part(wrapper, 'trigger').attributes('aria-expanded')).toBe('false')
    expect(wrapper.findAll('button[data-state="on"]')).toHaveLength(0)
    await open(wrapper)
    expect(inPage('[data-testid="period-preset"][aria-pressed="true"]').map(button => button.textContent!.trim())).toEqual(['Last 7 days'])
  })

  test('a range picked on the calendar is used as it is, and no day after today can be picked', async () => {
    const wrapper = await mountPicker()
    await open(wrapper)
    const day = (date: string) => inPage(`[data-testid="period-popover"] [data-date="${date}"]`)[0]!
    expect(day('2026-12-19').closest('[data-disabled]') ?? day('2026-12-19').getAttribute('aria-disabled')).toBeTruthy()
    for (const date of ['2026-12-03', '2026-12-09']) {
      day(date).dispatchEvent(new MouseEvent('mouseenter'))
      day(date).click()
      await flushPromises()
    }
    expect(value(wrapper)).toEqual({ unit: 'custom', from: '2026-12-03', to: '2026-12-09' })
  })

  test('the chosen days are blue and square-cornered, as every other choice in the admin', async () => {
    const wrapper = await mountPicker()
    await open(wrapper)
    const chosen = inPage('[data-testid="period-popover"] [data-selected]')
    expect(chosen.length).toBeGreaterThan(0)
    chosen.forEach((day) => {
      expect(day.className).toContain('cwa:data-selected:bg-accent')
      expect(day.className).not.toContain('rounded')
    })
  })

  test('is one named group whose parts are all reached by keyboard, says the new dates, and passes axe open and closed', async () => {
    const wrapper = await mountPicker()
    expect(part(wrapper, 'picker').attributes()).toMatchObject({ 'role': 'group', 'aria-label': 'Report dates' })
    for (const name of ['previous', 'trigger', 'next']) {
      expect(drawsFocusRing(part(wrapper, name).classes()), name).toBe(true)
      expect(part(wrapper, name).attributes('disabled')).toBeUndefined()
    }
    await part(wrapper, 'previous').trigger('click')
    expect(part(wrapper, 'announcer').text()).toBe('November 2026')
    expect(await axe(wrapper.element)).toHaveNoViolations()
    await open(wrapper)
    expect(await axe(document.body)).toHaveNoViolations()
  })
})
