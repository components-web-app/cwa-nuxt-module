// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { consola } from 'consola'
import { fakeFieldModel } from '../../../../../../playground/app/kit/fake-field-model'
import Input from '../../ui/Input.vue'
import { computed } from 'vue'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import { createAnnouncer, IDLE_STATE, useFieldProps } from './field-context'
import type { KitFieldProps } from './field-context'

vi.mock('#cwa/composables/public/cwa-resource-model', () => ({ useCwaResourceModel: vi.fn() }))

enableAutoUnmount(afterEach)

describe('kit field binding (#459)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  test('two bindings at once are an error in development', () => {
    const error = vi.spyOn(consola, 'error').mockImplementation(() => {})
    mount(Input, { props: { label: 'Title', model: fakeFieldModel('x'), modelValue: 'y' } })

    expect(error).toHaveBeenCalledWith('A kit control takes exactly one of `field`, `:model` or `v-model`, but was given `model` and `modelValue`.')
  })

  test('field="…" outside a tab is an error and leaves the control disabled', () => {
    const error = vi.spyOn(consola, 'error').mockImplementation(() => {})
    const wrapper = mount(Input, { props: { label: 'Title', field: 'title' } })

    expect(error).toHaveBeenCalledWith('`field="title"` needs a CwaUiManagerTab or CwaUiDialog around it; anywhere else, bind the control with :model or v-model')
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
  })

  test('the announcer clears and then sets its message, so the same words are voiced twice', () => {
    vi.useFakeTimers()
    const { message, announce } = createAnnouncer()

    announce('Saved')
    vi.advanceTimersByTime(100)
    expect(message.value).toBe('Saved')
    announce('Saved')
    expect(message.value).toBe('')
    vi.advanceTimersByTime(100)
    expect(message.value).toBe('Saved')
  })
})

describe('the props a kit control hands Field', () => {
  const model = computed(() => fakeFieldModel('Summer menu') as unknown as ResourceModelField<unknown>)
  const state = computed(() => IDLE_STATE)

  function fieldProps(props: Partial<KitFieldProps>, inactive?: () => boolean) {
    return useFieldProps({ label: 'Title', ...props }, { state, model, controlId: 'control', inactive }).value
  }

  test('a disabled control hands Field its reason; an enabled one, or one disabled with no reason, hands none', () => {
    expect(fieldProps({ disabled: true, disabledReason: 'Choose a layout first.' }).disabledReason).toBe('Choose a layout first.')
    expect(fieldProps({ disabled: false, disabledReason: 'Choose a layout first.' }).disabledReason).toBeUndefined()
    expect(fieldProps({ disabled: true }).disabledReason).toBeUndefined()
  })

  test('a disabled control is inactive, so Field reports no presence for it, and the control\'s own reasons (unbound, read-only) add to that', () => {
    expect(fieldProps({ disabled: true }).inactive).toBe(true)
    expect(fieldProps({}).inactive).toBe(false)
    expect(fieldProps({}, () => true).inactive).toBe(true)
    expect(fieldProps({ disabled: false }, () => false).inactive).toBe(false)
  })

  test('the label, info, description, optional, width, field name, state, model and control reach Field unchanged', () => {
    expect(fieldProps({ labelHidden: true, info: 'Shown in the menu.', description: 'Up to 60 characters.', optional: true, width: 'lg', field: 'title' })).toEqual({
      label: 'Title',
      labelHidden: true,
      info: 'Shown in the menu.',
      description: 'Up to 60 characters.',
      optional: true,
      width: 'lg',
      name: 'title',
      disabledReason: undefined,
      inactive: false,
      state: IDLE_STATE,
      model: model.value,
      controlId: 'control',
    })
  })
})
