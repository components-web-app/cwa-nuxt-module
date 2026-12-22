// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick } from 'vue'
import { axe } from '../../../../../../test/utils/axe'
import { fakeFieldModel } from '../../../../../../playground/app/kit/fake-field-model'
import type { FakeStatus } from '../../../../../../playground/app/kit/fake-field-model'
import Input from '../../ui/Input.vue'
import NumberInput from '../../ui/Number.vue'
import Toggle from '../../ui/Toggle.vue'
import Textarea from '../../ui/Textarea.vue'
import SecretInput from '../../ui/SecretInput.vue'
import Segmented from '../../ui/Segmented.vue'
import DatePicker from '../../ui/DatePicker.vue'
import DayRangePicker from '../../ui/DayRangePicker.vue'
import { modelFieldLabel } from '#cwa/resources/model-editors'
import type { FocusedPeer } from '#cwa/admin/realtime/presence'
import { formSurfaceKey } from './field-keys'

enableAutoUnmount(afterEach)

function mountInput(status: FakeStatus, extra: Record<string, unknown> = {}) {
  const model = fakeFieldModel<string>('Mine', status, 'Theirs')
  const wrapper = mount(Input, { props: { label: 'Title', model, ...extra }, attachTo: document.body })
  return { model, wrapper }
}

function line(wrapper: ReturnType<typeof mount>) {
  return wrapper.get('[data-testid="field-status-line"]').attributes('data-line')
}

async function focusField(wrapper: ReturnType<typeof mount>) {
  await flushPromises()
  wrapper.get<HTMLInputElement>('input').element.focus()
  await flushPromises()
}

function popover() {
  return document.querySelector<HTMLElement>('[data-testid="field-status-popover"]')
}

describe('Field and its status (#459)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('labels its model with its label, following a new label, so a save that fails once the bar no longer shows it is named by its label (#461)', async () => {
    const model = { ...fakeFieldModel<string>('Mine', 'idle'), editorKey: { iri: () => '/component/a', field: 'title' } }
    const wrapper = mount(Input, { props: { label: 'Title', model } })

    expect(modelFieldLabel(model.editorKey)).toBe('Title')
    await wrapper.setProps({ label: 'Heading' })
    expect(modelFieldLabel(model.editorKey)).toBe('Heading')
  })

  test.each([
    ['idle', undefined],
    ['pending', undefined],
    ['saving', 'saving'],
    ['saved', 'saved'],
    ['error', 'error'],
    ['conflict', 'conflict'],
  ] as const)('a %s field draws the edge line %s', (status, expected) => {
    const { wrapper } = mountInput(status)

    expect(line(wrapper)).toBe(expected)
  })

  test('saved shows for 1.18 s from when it was saved, then the line goes', async () => {
    vi.useFakeTimers()
    const { wrapper } = mountInput('saved')

    expect(line(wrapper)).toBe('saved')
    vi.advanceTimersByTime(1100)
    await nextTick()
    expect(line(wrapper)).toBe('saved')
    vi.advanceTimersByTime(100)
    await nextTick()
    expect(line(wrapper)).toBeUndefined()
  })

  test('a field being saved is busy, and one in error is invalid and described by what went wrong', () => {
    const saving = mountInput('saving').wrapper.get('input')
    expect(saving.attributes('aria-busy')).toBe('true')
    expect(saving.attributes('aria-invalid')).toBeUndefined()

    const failed = mountInput('error').wrapper
    const input = failed.get('input')
    expect(input.attributes('aria-invalid')).toBe('true')
    const description = document.getElementById(input.attributes('aria-describedby')!)
    expect(description?.textContent).toContain('Not saved. The connection dropped.')
  })

  test('focusing a field in error opens its popover at once, with Retry then Reset next in the tab order', async () => {
    const { wrapper } = mountInput('error')

    expect(popover()).toBeNull()
    await focusField(wrapper)

    const pop = popover()!
    expect(pop.getAttribute('aria-label')).toBe('Title: not saved')
    const tabbable = [...wrapper.element.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"])')]
    expect(tabbable.map(each => each.tagName === 'INPUT' ? 'input' : each.textContent?.trim())).toEqual(['input', 'Retry', 'Reset'])
  })

  test('Retry asks the model to send again and puts focus back in the field', async () => {
    const { model, wrapper } = mountInput('error')
    await focusField(wrapper)

    document.querySelector<HTMLElement>('[data-testid="field-status-retry"]')!.click()
    await flushPromises()

    expect(model.retried.value).toBe(1)
    expect(document.activeElement).toBe(wrapper.get('input').element)
    expect(popover()).toBeNull()
  })

  test('pressing Enter on Retry, having tabbed to it, sends again and puts focus back in the field, not on the button that goes away', async () => {
    const { model, wrapper } = mountInput('error')
    await focusField(wrapper)

    const retry = document.querySelector<HTMLElement>('[data-testid="field-status-retry"]')!
    retry.focus()
    await flushPromises()
    retry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    retry.click()
    await flushPromises()

    expect(model.retried.value).toBe(1)
    expect(popover()).toBeNull()
    expect(document.activeElement).toBe(wrapper.get('input').element)
  })

  test('Escape from Reset, having tabbed to it, closes the popover and puts focus back in the field', async () => {
    const { wrapper } = mountInput('error')
    await focusField(wrapper)

    const reset = document.querySelector<HTMLElement>('[data-testid="field-status-reset"]')!
    reset.focus()
    await flushPromises()
    reset.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(popover()).toBeNull()
    expect(document.activeElement).toBe(wrapper.get('input').element)
  })

  test('Reset puts the last saved value back', async () => {
    const { model, wrapper } = mountInput('error')
    model.model.value = 'Typed'
    await focusField(wrapper)

    document.querySelector<HTMLElement>('[data-testid="field-status-reset"]')!.click()
    await flushPromises()

    expect(model.model.value).toBe('Mine')
    expect(model.status.value).toBe('idle')
  })

  test('a field in conflict is read-only, so nothing typed is lost to Use theirs or saved by Keep mine unread, and stays focusable, so its popover and buttons can be reached', async () => {
    const { model, wrapper } = mountInput('conflict')
    const input = wrapper.get<HTMLInputElement>('input')

    expect(input.attributes('readonly')).toBeDefined()
    expect(input.attributes('disabled')).toBeUndefined()
    await input.setValue('Typed over the conflict')
    expect(model.model.value).toBe('Mine')
    await focusField(wrapper)
    expect(document.activeElement).toBe(input.element)
    expect(document.querySelector('[data-testid="field-status-theirs"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="field-status-mine"]')).not.toBeNull()
  })

  test.each([
    ['Use theirs', 'field-status-theirs', 'Theirs'],
    ['Keep mine', 'field-status-mine', 'Mine'],
  ])('after %s the field can be edited again', async (_, button, kept) => {
    const { model, wrapper } = mountInput('conflict')
    await focusField(wrapper)
    document.querySelector<HTMLElement>(`[data-testid="${button}"]`)!.click()
    await flushPromises()
    const input = wrapper.get<HTMLInputElement>('input')

    expect(model.model.value).toBe(kept)
    expect(input.attributes('readonly')).toBeUndefined()
    await input.setValue('Typed after choosing')
    expect(model.model.value).toBe('Typed after choosing')
  })

  test('a number field in conflict is read-only too, through the same field model', async () => {
    const model = fakeFieldModel<number | null>(3, 'conflict', 5)
    const wrapper = mount(NumberInput, { props: { label: 'Columns', model }, attachTo: document.body })
    const input = wrapper.get<HTMLInputElement>('input')

    expect(input.attributes('readonly')).toBeDefined()
    await input.setValue('9')
    await input.trigger('change')
    expect(model.model.value).toBe(3)
  })

  test.each([
    ['textarea', Textarea, 'textarea', 'Mine'],
    ['secret', SecretInput, 'input', 'mine-secret'],
  ] as const)('a %s field in conflict is read-only too', async (_, component, selector, mine) => {
    const model = fakeFieldModel<string>(mine, 'conflict', 'theirs')
    const wrapper = mount(component as never, { props: { label: 'Body', model }, attachTo: document.body })
    const control = wrapper.get<HTMLInputElement>(selector)

    expect(control.attributes('readonly')).toBeDefined()
    await control.setValue('Typed over the conflict')
    expect(model.model.value).toBe(mine)
  })

  test('#850 a number field in conflict takes no step from its buttons or keys, and its step buttons say they are unavailable', async () => {
    const model = fakeFieldModel<number | null>(3, 'conflict', 5)
    const wrapper = mount(NumberInput, { props: { label: 'Columns', model }, attachTo: document.body })
    const input = wrapper.get<HTMLInputElement>('input')

    for (const step of ['up', 'down']) {
      const button = wrapper.get(`[data-step="${step}"]`)
      expect(button.attributes('aria-disabled')).toBe('true')
      await button.trigger('click')
    }
    await input.trigger('keydown', { key: 'ArrowUp' })
    await input.trigger('keydown', { key: 'PageDown' })
    expect(model.model.value).toBe(3)
    expect(input.element.value).toBe('3')
  })

  test('#850 a segmented field in conflict keeps its choice when another segment is pressed, and its segments say they are unavailable', async () => {
    const model = fakeFieldModel<string>('page', 'conflict', 'url')
    const wrapper = mount(Segmented, { props: { label: 'Link to', model, options: [{ label: 'Page', value: 'page' }, { label: 'URL', value: 'url' }] }, attachTo: document.body })
    const segments = wrapper.get('[data-testid="segmented"]').findAll('button')

    expect(segments.map(segment => segment.attributes('aria-disabled'))).toEqual(['true', 'true'])
    await segments[1]!.trigger('click')
    expect(model.model.value).toBe('page')
    expect(segments[0]!.attributes('aria-pressed')).toBe('true')
  })

  test('#850 a secret in conflict offers Replace and Remove as unavailable, and Remove changes nothing', async () => {
    const model = fakeFieldModel<string | { set: boolean } | null>({ set: true }, 'conflict', null)
    const wrapper = mount(SecretInput, { props: { label: 'API key', model }, attachTo: document.body })

    for (const id of ['secret-replace', 'secret-remove']) {
      expect(wrapper.get(`[data-testid="${id}"]`).attributes('aria-disabled')).toBe('true')
    }
    await wrapper.get('[data-testid="secret-remove"]').trigger('click')
    expect(model.model.value).toEqual({ set: true })
  })

  test('#850 a date picker in conflict does not open its calendar, and its date field is read-only', async () => {
    const model = fakeFieldModel<string>('2026-12-01T10:00:00.000Z', 'conflict', '2026-12-02T10:00:00.000Z')
    const wrapper = mount(DatePicker, { props: { label: 'Go live', model }, attachTo: document.body })

    expect(wrapper.find('[data-readonly]').exists()).toBe(true)
    await wrapper.get('[data-date-picker-trigger]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-month-label]')).toBeNull()
  })

  test('#850 a day range picker in conflict does not open', async () => {
    const model = fakeFieldModel<[string, string]>(['2026-12-01', '2026-12-07'], 'conflict', ['2026-12-02', '2026-12-08'])
    const wrapper = mount(DayRangePicker, { props: { label: 'Show between', model }, attachTo: document.body })

    await wrapper.get('[data-testid="day-range-trigger"]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="day-range-popover"]')).toBeNull()
  })

  test('#850 a date picker\'s calendar open when a conflict arrives closes, and stays closed once it is resolved', async () => {
    const model = fakeFieldModel<string>('2026-12-01T10:00:00.000Z', 'idle', '2026-12-02T10:00:00.000Z')
    const wrapper = mount(DatePicker, { props: { label: 'Go live', model }, attachTo: document.body })
    await wrapper.get('[data-date-picker-trigger]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-month-label]')).not.toBeNull()

    model.status.value = 'conflict'
    await flushPromises()
    expect(document.body.querySelector('[data-month-label]')).toBeNull()
    model.status.value = 'idle'
    await flushPromises()

    expect(document.body.querySelector('[data-month-label]')).toBeNull()
  })

  test('#850 a date picker\'s calendar pressed during a conflict does not open once it is resolved', async () => {
    const model = fakeFieldModel<string>('2026-12-01T10:00:00.000Z', 'conflict', '2026-12-02T10:00:00.000Z')
    const wrapper = mount(DatePicker, { props: { label: 'Go live', model }, attachTo: document.body })
    await wrapper.get('[data-date-picker-trigger]').trigger('click')
    await flushPromises()
    model.status.value = 'idle'
    await flushPromises()

    expect(document.body.querySelector('[data-month-label]')).toBeNull()
  })

  test('#850 a day range picker open when a conflict arrives closes, and stays closed once it is resolved', async () => {
    const model = fakeFieldModel<[string, string]>(['2026-12-01', '2026-12-07'], 'idle', ['2026-12-02', '2026-12-08'])
    const wrapper = mount(DayRangePicker, { props: { label: 'Show between', model }, attachTo: document.body })
    await wrapper.get('[data-testid="day-range-trigger"]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="day-range-popover"]')).not.toBeNull()

    model.status.value = 'conflict'
    await flushPromises()
    expect(document.body.querySelector('[data-testid="day-range-popover"]')).toBeNull()
    model.status.value = 'idle'
    await flushPromises()

    expect(document.body.querySelector('[data-testid="day-range-popover"]')).toBeNull()
  })

  test('#850 a day range picker pressed during a conflict does not open once it is resolved', async () => {
    const model = fakeFieldModel<[string, string]>(['2026-12-01', '2026-12-07'], 'conflict', ['2026-12-02', '2026-12-08'])
    const wrapper = mount(DayRangePicker, { props: { label: 'Show between', model }, attachTo: document.body })
    await wrapper.get('[data-testid="day-range-trigger"]').trigger('click')
    await flushPromises()
    model.status.value = 'idle'
    await flushPromises()

    expect(document.body.querySelector('[data-testid="day-range-popover"]')).toBeNull()
  })

  test('a toggle in conflict is read-only: it stays focusable and a press changes nothing', async () => {
    const model = fakeFieldModel<boolean>(false, 'conflict', true)
    const wrapper = mount(Toggle, { props: { label: 'Featured', model }, attachTo: document.body })
    const toggle = wrapper.get<HTMLButtonElement>('[role="switch"]')

    expect(toggle.attributes('disabled')).toBeUndefined()
    expect(toggle.attributes('aria-readonly')).toBe('true')
    await toggle.trigger('click')
    expect(model.model.value).toBe(false)
  })

  test('a conflict shows both values and takes theirs on Use theirs', async () => {
    const { model, wrapper } = mountInput('conflict')
    await focusField(wrapper)

    expect(popover()!.textContent).toContain('Alex changed this while you were editing.')
    expect(popover()!.textContent).toContain('Theirs')
    expect(popover()!.textContent).toContain('Mine')
    document.querySelector<HTMLElement>('[data-testid="field-status-theirs"]')!.click()
    await flushPromises()

    expect(model.model.value).toBe('Theirs')
  })

  test('hovering opens the popover only after 300 ms, so passing over a field does not', async () => {
    vi.useFakeTimers()
    const { wrapper } = mountInput('error')
    await nextTick()
    const box = wrapper.get('input').element.closest('.cwa\\:relative:not(.cwa\\:group\\/field)')!

    box.dispatchEvent(new MouseEvent('mouseenter'))
    vi.advanceTimersByTime(250)
    await nextTick()
    expect(popover()).toBeNull()
    vi.advanceTimersByTime(60)
    await nextTick()
    await nextTick()
    expect(popover()).not.toBeNull()
  })

  test('info is a named ⓘ whose text also describes the control', () => {
    const { wrapper } = mountInput('idle', { info: 'Shown as the page heading.' })

    expect(wrapper.get('[data-testid="field-info"]').attributes('aria-label')).toBe('About Title')
    const described = wrapper.get('input').attributes('aria-describedby')!
    expect(document.getElementById(described)?.textContent).toBe('Shown as the page heading.')
  })

  test.each(['idle', 'saving', 'saved', 'error', 'conflict'] as const)('a %s field has no axe violations', async (status) => {
    const { wrapper } = mountInput(status, { info: 'Shown as the page heading.' })
    await focusField(wrapper)

    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('Field\'s disabled reason (#461)', () => {
  test.each([
    ['a manager row', {}],
    ['a dialog', { [formSurfaceKey as symbol]: { unsaved: () => false, register: () => () => {} } }],
  ])('in %s, a disabled reason is said behind the ⓘ, which stays reachable', async (_place, provide) => {
    const wrapper = mount(Input, { props: { label: 'Layout', modelValue: 'Kitchens', disabled: true, disabledReason: 'Choose a layout first.' }, global: { provide }, attachTo: document.body })
    await flushPromises()

    expect(wrapper.findAll('.cwa\\:sr-only').map(element => element.text()).join(' ')).toContain('Choose a layout first.')
    expect(wrapper.find('[data-testid="field-info"]').exists()).toBe(true)
  })
})

describe('Field\'s co-editing presence (#461)', () => {
  const MIA = { user: { id: '/_/users/mia', name: 'Mia' }, name: 'Mia', colour: '#d946ef', isSelf: false, clientIds: ['tab-mia'] } as FocusedPeer

  function presenceModel(peers: FocusedPeer[] = []) {
    return {
      ...fakeFieldModel('Summer menu'),
      focusedBy: computed(() => peers),
      focusListeners: { onFocusin: vi.fn(), onFocusout: vi.fn(), onPointerdown: vi.fn() },
      blur: vi.fn(),
    }
  }

  function mountWith(model: ReturnType<typeof presenceModel>, props: Record<string, unknown> = {}, provide: Record<symbol, unknown> = {}) {
    return mount(Input, { props: { label: 'Field', model, ...props }, global: { provide }, attachTo: document.body })
  }

  function press(wrapper: ReturnType<typeof mountWith>) {
    const control = wrapper.get('input').element
    control.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    control.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    control.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  }

  test.each([
    ['a manager row', {}],
    ['a dialog', { [formSurfaceKey as symbol]: { unsaved: () => false, register: () => () => {} } }],
  ])('in %s, another editor in the field outlines the control, never its visible label, and names them on its flag', async (_place, provide) => {
    const wrapper = mountWith(presenceModel([MIA]), {}, provide)
    await flushPromises()

    const outline = wrapper.get('[data-testid="field-presence"]')
    expect(outline.attributes('style')).toContain('box-shadow: inset 0 0 0 2px #d946ef')
    expect(wrapper.get('[data-testid="field-presence-flag"]').text()).toBe('Mia')
    expect(outline.element.parentElement!.contains(wrapper.get('input').element)).toBe(true)
    const labels = [...wrapper.element.parentElement!.querySelectorAll('label')].filter(label => label.textContent?.trim() === 'Field' && !label.closest('.cwa\\:sr-only') && !label.classList.contains('cwa:sr-only'))
    expect(labels).toHaveLength(1)
    expect(outline.element.parentElement!.contains(labels[0]!)).toBe(false)
    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  test('focusing the control and pressing on it report this editor in the field', () => {
    const model = presenceModel()
    press(mountWith(model))

    expect(model.focusListeners.onFocusin).toHaveBeenCalledOnce()
    expect(model.focusListeners.onPointerdown).toHaveBeenCalledOnce()
    expect(model.focusListeners.onFocusout).toHaveBeenCalledOnce()
  })

  test('a focused field that becomes inactive reports leaving it (#476 review 3)', async () => {
    const model = presenceModel()
    const wrapper = mountWith(model)
    await wrapper.get('input').trigger('focusin')
    expect(model.blur).not.toHaveBeenCalled()

    await wrapper.setProps({ disabled: true })

    expect(model.blur).toHaveBeenCalledOnce()
  })

  test('an inactive field reports nothing, and still shows who is in it', async () => {
    const model = presenceModel([MIA])
    const wrapper = mountWith(model, { disabled: true })
    await flushPromises()
    press(wrapper)

    expect(model.focusListeners.onFocusin).not.toHaveBeenCalled()
    expect(model.focusListeners.onPointerdown).not.toHaveBeenCalled()
    expect(model.focusListeners.onFocusout).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="field-presence-flag"]').text()).toBe('Mia')
  })
})
