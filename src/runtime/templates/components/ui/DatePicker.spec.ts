// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { resetLocalTimeZone } from '@internationalized/date'
import { axe } from '../../../../../test/utils/axe'
import { drawsOpenLine, drawsOpenState, failingInk, fillsOnHover, shownColour, shownFill } from '../../../../../test/utils/kit-css'
import { fakeFieldModel } from '../../../../../playground/app/kit/fake-field-model'
import { defineComponent, h, provide } from 'vue'
import DatePicker from './DatePicker.vue'
import { formSurfaceKey } from '../core/ui/field-keys'
import Field from '../core/ui/Field.vue'
import { formatDateTime } from '#cwa/resources/date-time-input'

const originalTz = process.env.TZ

function mountPicker(props: { modelValue?: string | null, min?: string, label?: string, clearable?: boolean, disabled?: boolean } = {}) {
  return mount(DatePicker, {
    props: { modelValue: null, label: 'Go live', ...props },
    attachTo: document.body,
  })
}

type Picker = ReturnType<typeof mountPicker>

async function openCalendar(wrapper: Picker) {
  await wrapper.find('[data-date-picker-trigger]').trigger('click')
  await flushPromises()
}

function inBody<T extends Element = HTMLElement>(selector: string) {
  return document.body.querySelector<T>(selector)
}

async function pickDay(date: string) {
  inBody(`[data-date="${date}"]`)!.click()
  await flushPromises()
}

function segment(wrapper: Picker, part: string) {
  return wrapper.find(`[data-segment="${part}"]`)
}

function emitted(wrapper: Picker) {
  return (wrapper.emitted('update:modelValue') ?? []).map(([value]) => value)
}

describe('CwaUiDatePicker', () => {
  beforeEach(() => {
    process.env.TZ = 'Europe/London'
    resetLocalTimeZone()
    vi.useFakeTimers({ now: new Date('2026-09-25T12:00:00Z'), toFake: ['Date'] })
  })

  afterEach(() => {
    process.env.TZ = originalTz
    resetLocalTimeZone()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  describe('clearing a date that is optional', () => {
    const clear = (wrapper: Picker) => wrapper.find('[data-testid="date-picker-clear"]')

    test('a button beside the field takes the date away, empties every part of it and leaves the focus on the field', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z', clearable: true, label: 'Ends' })
      expect(clear(wrapper).attributes('aria-label')).toBe('Clear Ends')
      expect(await axe(wrapper.element)).toHaveNoViolations()

      await clear(wrapper).trigger('click')
      await wrapper.setProps({ modelValue: null })
      await flushPromises()
      expect(emitted(wrapper)).toEqual([null])
      expect(segment(wrapper, 'day').text()).not.toBe('01')
      expect(clear(wrapper).exists()).toBe(false)
      expect(document.activeElement).toBe(wrapper.get('[data-date-picker-trigger]').element)
    })

    test.each([
      ['empty', { clearable: true }],
      ['disabled', { clearable: true, modelValue: '2026-10-01T08:00:00.000Z', disabled: true }],
      ['not clearable', { modelValue: '2026-10-01T08:00:00.000Z' }],
    ])('a field that is %s has no such button', (_, props) => {
      expect(clear(mountPicker(props)).exists()).toBe(false)
    })
  })

  describe('the field', () => {
    test('shows the value on the editor own clock', () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z' })

      expect(['day', 'month', 'year', 'hour', 'minute'].map(part => segment(wrapper, part).text()))
        .toEqual(['01', '10', '2026', '09', '00'])
    })

    test('its label names the field for assistive technology', () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z', label: 'Goes live' })
      const label = wrapper.find('label')

      expect(label.text()).toBe('Goes live')
      expect(wrapper.find('[role="group"]').attributes('aria-labelledby')).toBe(label.attributes('id'))
    })

    test('keeps the time zone out of the field, naming it with the offset at the chosen date on the calendar button', () => {
      const winter = mountPicker({ modelValue: '2026-12-01T09:00:00.000Z' })
      const summer = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z' })

      expect(winter.find('[role="group"]').text()).not.toContain('UTC')
      expect(winter.find('[data-date-picker-trigger]').attributes('title')).toBe('Times are in Europe/London, UTC+00:00')
      expect(summer.find('[data-date-picker-trigger]').attributes('title')).toBe('Times are in Europe/London, UTC+01:00')
    })

    test('changing the hour emits that moment in UTC', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z' })

      await segment(wrapper, 'hour').trigger('keydown', { key: 'ArrowUp' })

      expect(emitted(wrapper)).toEqual(['2026-10-01T09:00:00.000Z'])
    })

    test('minutes step by five', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z' })

      await segment(wrapper, 'minute').trigger('keydown', { key: 'ArrowUp' })

      expect(emitted(wrapper)).toEqual(['2026-10-01T08:05:00.000Z'])
    })

    test('never emits a time before min, even when the field is changed to one', async () => {
      const wrapper = mountPicker({ modelValue: '2026-09-25T12:05:00.000Z', min: '2026-09-25T12:02:00.000Z' })

      await segment(wrapper, 'hour').trigger('keydown', { key: 'ArrowDown' })

      expect(emitted(wrapper)).toEqual([])
    })
  })

  describe('typing a time before min (#649)', () => {
    async function type(wrapper: Picker, part: string, keys: string) {
      const input = segment(wrapper, part)
      ;(input.element as HTMLElement).focus()
      for (const key of keys) {
        await input.trigger('keydown', { key })
      }
      await flushPromises()
    }

    async function leave(wrapper: Picker) {
      wrapper.get('[role="group"]').element.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
      await flushPromises()
    }

    const min = '2026-09-25T12:47:00.000Z'

    function mountBound(modelValue: string) {
      const wrapper: Picker = mount(DatePicker, {
        props: {
          modelValue,
          min,
          'label': 'Go live',
          'onUpdate:modelValue': (next: string | null | undefined) => wrapper.setProps({ modelValue: next }),
        },
        attachTo: document.body,
      })
      return wrapper
    }

    test('keeps each typed digit, saving nothing, until the field is left', async () => {
      const wrapper = mountBound('2026-09-25T12:55:00.000Z')

      await type(wrapper, 'minute', '1')
      expect(segment(wrapper, 'minute').text()).toBe('01')
      await type(wrapper, 'minute', '0')

      expect(segment(wrapper, 'minute').text()).toBe('10')
      expect(emitted(wrapper)).toEqual([])
    })

    test('leaving the field with a time before min saves the earliest allowed time and shows it', async () => {
      const wrapper = mountBound('2026-09-25T12:55:00.000Z')
      await type(wrapper, 'minute', '10')

      await leave(wrapper)

      expect(emitted(wrapper)).toEqual(['2026-09-25T12:50:00.000Z'])
      expect(segment(wrapper, 'minute').text()).toBe('50')
    })

    test('moving between the field\'s own segments is not leaving it', async () => {
      const wrapper = mountBound('2026-09-25T12:55:00.000Z')
      await type(wrapper, 'minute', '10')

      wrapper.get('[role="group"]').element.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: segment(wrapper, 'hour').element }))
      await flushPromises()

      expect(emitted(wrapper)).toEqual([])
      expect(segment(wrapper, 'minute').text()).toBe('10')
    })

    test('typing on to an allowed time saves it as typed', async () => {
      const wrapper = mountBound('2026-09-25T13:30:00.000Z')

      await type(wrapper, 'hour', '13')
      await type(wrapper, 'minute', '55')

      expect(emitted(wrapper)).toEqual(['2026-09-25T12:55:00.000Z'])
      expect(segment(wrapper, 'hour').text()).toBe('13')
      expect(segment(wrapper, 'minute').text()).toBe('55')
    })

    test('leaving a time stepped before min, whose earliest allowed time is already the value, shows the value again', async () => {
      const wrapper = mountBound('2026-09-25T12:50:00.000Z')
      await segment(wrapper, 'hour').trigger('keydown', { key: 'ArrowDown' })
      await flushPromises()
      expect(segment(wrapper, 'hour').text()).toBe('12')

      await leave(wrapper)

      expect(emitted(wrapper)).toEqual([])
      expect(segment(wrapper, 'hour').text()).toBe('13')
      expect(segment(wrapper, 'minute').text()).toBe('50')
    })

    test('a new value from outside replaces a held time', async () => {
      const wrapper = mountBound('2026-09-25T12:55:00.000Z')
      await type(wrapper, 'minute', '10')

      await wrapper.setProps({ modelValue: '2026-09-25T14:00:00.000Z' })
      expect(segment(wrapper, 'hour').text()).toBe('15')
      expect(segment(wrapper, 'minute').text()).toBe('00')

      await leave(wrapper)
      expect(emitted(wrapper)).toEqual([])
    })

    describe('while it is held (#655)', () => {
      const line = 'Choose 25 Sep 2026, 13:50 or later.'

      function onSurface(props: Record<string, unknown>) {
        const wrapper = mount(defineComponent({
          setup() {
            provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })
            return () => h(DatePicker, { label: 'Go live', min, ...props })
          },
        }), { attachTo: document.body })
        return wrapper as unknown as Picker
      }

      function invalidLine(wrapper: Picker) {
        return wrapper.find('[data-testid="date-picker-invalid"]')
      }

      function looksInvalid(wrapper: Picker) {
        const group = wrapper.get('[role="group"]')
        return group.attributes('aria-invalid') === 'true' && group.classes().includes('cwa:bg-field-danger')
      }

      test('in the bar the field looks invalid, its line naming the earliest allowed time as the field shows times, and describing the field', async () => {
        const wrapper = mountBound('2026-09-25T12:55:00.000Z')
        expect(looksInvalid(wrapper)).toBe(false)
        expect(invalidLine(wrapper).exists()).toBe(false)

        await type(wrapper, 'minute', '10')

        expect(looksInvalid(wrapper)).toBe(true)
        expect(invalidLine(wrapper).text()).toBe(line)
        expect(wrapper.get('[role="group"]').attributes('aria-describedby')?.split(' ')).toContain(invalidLine(wrapper).attributes('id'))
      })

      test('on a form surface the line is the field\'s error line, describing the field', async () => {
        const wrapper = onSurface({ modelValue: '2026-09-25T12:55:00.000Z' })
        await type(wrapper, 'minute', '10')

        expect(looksInvalid(wrapper)).toBe(true)
        expect(wrapper.get('[data-testid="field-error"]').text()).toBe(line)
        expect(wrapper.get('[role="group"]').attributes('aria-describedby')?.split(' ')).toContain(wrapper.get('[data-testid="field-error"]').attributes('id'))
        expect(invalidLine(wrapper).exists()).toBe(false)
        wrapper.unmount()
      })

      test('typing on to an allowed time clears it', async () => {
        const wrapper = mountBound('2026-09-25T13:30:00.000Z')
        await type(wrapper, 'hour', '13')
        expect(looksInvalid(wrapper)).toBe(true)

        await type(wrapper, 'minute', '55')

        expect(looksInvalid(wrapper)).toBe(false)
        expect(invalidLine(wrapper).exists()).toBe(false)
      })

      test('leaving the field, which moves it to the earliest allowed time, clears it', async () => {
        const wrapper = mountBound('2026-09-25T12:55:00.000Z')
        await type(wrapper, 'minute', '10')

        await leave(wrapper)

        expect(looksInvalid(wrapper)).toBe(false)
        expect(invalidLine(wrapper).exists()).toBe(false)
      })

      test('leaving the field when the earliest allowed time is already the value clears it', async () => {
        const wrapper = mountBound('2026-09-25T12:50:00.000Z')
        await segment(wrapper, 'hour').trigger('keydown', { key: 'ArrowDown' })
        await flushPromises()
        expect(looksInvalid(wrapper)).toBe(true)

        await leave(wrapper)

        expect(looksInvalid(wrapper)).toBe(false)
      })

      test('a new value from outside clears it', async () => {
        const wrapper = mountBound('2026-09-25T12:55:00.000Z')
        await type(wrapper, 'minute', '10')

        await wrapper.setProps({ modelValue: '2026-09-25T14:00:00.000Z' })

        expect(looksInvalid(wrapper)).toBe(false)
        expect(invalidLine(wrapper).exists()).toBe(false)
      })

      test('an invalid message from the consumer wins over it, in the bar and on a form surface, and stays once it clears', async () => {
        const consumer = 'The route must stop being live after it goes live.'
        const bar = mountBound('2026-09-25T12:55:00.000Z')
        await bar.setProps({ invalid: consumer })
        await type(bar, 'minute', '10')
        expect(invalidLine(bar).text()).toBe(consumer)
        expect(looksInvalid(bar)).toBe(true)
        await leave(bar)
        expect(invalidLine(bar).text()).toBe(consumer)

        const surface = onSurface({ modelValue: '2026-09-25T12:55:00.000Z', invalid: consumer })
        await type(surface, 'minute', '10')
        expect(surface.get('[data-testid="field-error"]').text()).toBe(consumer)
        surface.unmount()
      })

      test('has no axe violations, in the bar and on a form surface', async () => {
        const bar = mountBound('2026-09-25T12:55:00.000Z')
        await type(bar, 'minute', '10')
        expect(invalidLine(bar).exists()).toBe(true)
        expect(await axe(bar.element as HTMLElement)).toHaveNoViolations()
        bar.unmount()

        const surface = onSurface({ modelValue: '2026-09-25T12:55:00.000Z' })
        await type(surface, 'minute', '10')
        expect(surface.find('[data-testid="field-error"]').exists()).toBe(true)
        expect(await axe(document.body)).toHaveNoViolations()
        surface.unmount()
      })
    })
  })

  test('the calendar button is the control\'s width beside the field, and a full hit target square on a touch screen', () => {
    const wrapper = mountPicker()
    const classes = wrapper.get('[data-date-picker-trigger]').classes()

    expect(classes).toEqual(expect.arrayContaining(['cwa:h-control', 'cwa:w-control', 'cwa:shrink-0', 'cwa:pointer-coarse:size-hit']))
    expect(classes).not.toContain('cwa:w-9')
  })

  test('the calendar button shows the calendar open by turning its glyph the accent blue, with no fill behind it, and goes back to muted once it closes; hovering changes only the glyph\'s colour; no axe violations open', async () => {
    const wrapper = mountPicker()
    const button = () => wrapper.get('[data-date-picker-trigger]').element
    const glyph = () => button().querySelector('svg')!
    expect(drawsOpenState(button())).toBe(false)
    expect(shownColour(glyph())).toBe('fg-muted')
    expect(fillsOnHover(button())).toBe(false)
    expect(button().classList).toContain('cwa:hover:text-fg')

    await openCalendar(wrapper)
    expect(drawsOpenState(button())).toBe(true)
    expect(drawsOpenLine(button())).toBe(false)
    expect(shownColour(glyph())).toBe('accent-fg')
    expect(shownFill(button())).toBeUndefined()
    expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations()

    await wrapper.get('[data-date-picker-trigger]').trigger('click')
    await flushPromises()
    expect(drawsOpenState(button())).toBe(false)
    expect(shownColour(glyph())).toBe('fg-muted')
    wrapper.unmount()
  })

  describe('the calendar', () => {
    test('opens on the month of the value with that day selected', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z' })
      await openCalendar(wrapper)

      expect(inBody('[data-month-label]')!.textContent).toContain('October 2026')
      expect(inBody('[data-date="2026-10-01"]')!.hasAttribute('data-selected')).toBe(true)
    })

    test('is named after the field, in the day, month and year views, never reka\'s "Event Date" (#664)', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z', label: 'Go live' })
      await openCalendar(wrapper)
      const name = () => inBody('[data-month-label]')!.closest('[aria-label]')!.getAttribute('aria-label')

      expect(name()).toBe('Go live, October 2026')
      inBody<HTMLButtonElement>('button[data-month-label]')!.click()
      await flushPromises()
      expect(name()).toBe('Go live, 2026')
      inBody<HTMLButtonElement>('button[data-month-label]')!.click()
      await flushPromises()
      expect(name()).toMatch(/^Go live, /)
      expect(document.body.textContent).not.toContain('Event Date')
      expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations()
    })

    test('opens on the current month, with today marked, when there is no value', async () => {
      const wrapper = mountPicker()
      await openCalendar(wrapper)

      expect(inBody('[data-month-label]')!.textContent).toContain('September 2026')
      expect(inBody('[data-date="2026-09-25"]')!.hasAttribute('data-today')).toBe(true)
    })

    test('picking a day keeps the chosen time, saved as that moment in UTC, and closes', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T16:30:00.000Z' })
      await openCalendar(wrapper)

      await pickDay('2026-10-02')

      expect(emitted(wrapper)).toEqual(['2026-10-02T16:30:00.000Z'])
      expect(inBody('[data-month-label]')).toBeNull()
    })

    test('keeps the local time across the clocks going back', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-24T08:00:00.000Z' })
      await openCalendar(wrapper)

      await pickDay('2026-10-26')

      expect(emitted(wrapper)).toEqual(['2026-10-26T09:00:00.000Z'])
    })

    test('picking a day with no value yet uses 09:00', async () => {
      const wrapper = mountPicker()
      await openCalendar(wrapper)

      await pickDay('2026-09-30')

      expect(emitted(wrapper)).toEqual(['2026-09-30T08:00:00.000Z'])
    })

    test('days before min cannot be picked', async () => {
      const wrapper = mountPicker({ min: '2026-09-25T12:02:00.000Z' })
      await openCalendar(wrapper)

      expect(inBody('[data-date="2026-09-24"]')!.hasAttribute('data-disabled')).toBe(true)
      expect(inBody('[data-date="2026-09-25"]')!.hasAttribute('data-disabled')).toBe(false)

      await pickDay('2026-09-24')
      expect(emitted(wrapper)).toEqual([])
    })

    test('picking the day of min at an earlier time lands on the earliest allowed time', async () => {
      const wrapper = mountPicker({ modelValue: '2026-09-28T08:00:00.000Z', min: '2026-09-25T12:02:00.000Z' })
      await openCalendar(wrapper)

      await pickDay('2026-09-25')

      expect(emitted(wrapper)).toEqual(['2026-09-25T12:05:00.000Z'])
    })

    test('Escape closes it without changing the value', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-15T08:00:00.000Z' })
      await openCalendar(wrapper)

      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()

      expect(inBody('[data-month-label]')).toBeNull()
      expect(emitted(wrapper)).toEqual([])
    })
  })

  describe('on the kit field (#460)', () => {
    test('a model is shown and written, and its save state is the edge line with the field marked invalid on error', async () => {
      const model = fakeFieldModel<string>('2026-10-01T08:00:00.000Z', 'error')
      const wrapper = mount(DatePicker, { props: { label: 'Go live', model }, attachTo: document.body })

      expect(segment(wrapper, 'hour').text()).toBe('09')
      expect(wrapper.get('[data-testid="field-status-line"]').attributes('data-line')).toBe('error')
      expect(wrapper.get('[role="group"]').attributes('aria-invalid')).toBe('true')

      await segment(wrapper, 'hour').trigger('keydown', { key: 'ArrowUp' })
      expect(model.model.value).toBe('2026-10-01T09:00:00.000Z')
    })

    test('has no axe violations', async () => {
      const wrapper = mountPicker({ modelValue: '2026-10-01T08:00:00.000Z', label: 'Go live' })

      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
    })
  })
})

describe('the calendar\'s colours (#660)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-09-25T12:00:00Z'), toFake: ['Date'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  test('come only from kit tokens, and every letter on it, days outside the month included, is at least 4.5:1, in both themes', async () => {
    await openCalendar(mountPicker())
    const panel = inBody('[role="dialog"]')!
    const outside = [...panel.querySelectorAll<HTMLElement>('[data-outside-view]')]

    expect(outside.length).toBeGreaterThan(0)
    expect(shownFill(panel)).toBe('surface-menu')
    expect(panel.innerHTML).not.toMatch(/cwa:[\w:-]*(?:stone|light|dark)\b/)
    expect(failingInk(panel)).toEqual([])
  })
})

describe('DatePicker in a conflict (#461)', () => {
  test('hands the field a format, so theirs and yours read as the control shows them', () => {
    const wrapper = mount(DatePicker, { props: { label: 'Go live', modelValue: '2026-11-20T09:00:00.000Z' } })
    const format = wrapper.findComponent(Field).props('format') as (value: unknown) => string
    expect(format('2026-11-20T09:00:00.000Z')).toBe(formatDateTime('2026-11-20T09:00:00.000Z'))
    expect(format('2026-11-20T09:00:00.000Z')).not.toContain('T09')
  })
})

describe('DatePicker on a page or modal surface', () => {
  test('a date the API refused is the error line below the field and marks the date invalid (api-components-bundle#656)', async () => {
    const wrapper = mount(defineComponent({
      setup() {
        provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })
        return () => h(DatePicker, { label: 'Ends on', modelValue: '2026-11-20T09:00:00.000Z', invalid: 'The route must stop being live after it goes live.' })
      },
    }), { attachTo: document.body })

    expect(wrapper.get('[data-testid="field-error"]').text()).toBe('The route must stop being live after it goes live.')
    expect(wrapper.get('[aria-invalid="true"]').attributes('aria-describedby')?.split(' ')).toContain(wrapper.get('[data-testid="field-error"]').attributes('id'))
    expect(await axe(document.body)).toHaveNoViolations()
    wrapper.unmount()
  })
})
