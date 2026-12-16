// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, provide, ref } from 'vue'
import { consola } from 'consola'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'
import { formSurfaceKey, managerTabKey } from '../core/ui/field-keys'
import Textarea from './Textarea.vue'
import { fieldDisabled, placeholderLook } from '../core/ui/field-looks'

enableAutoUnmount(afterEach)

function inModal(render: () => any, unsaved: string[] = []) {
  return mount(defineComponent({
    setup() {
      provide(formSurfaceKey, { unsaved: field => unsaved.includes(field), register: () => () => {} })
      return render
    },
  }), { attachTo: document.body })
}

describe('CwaUiTextarea (#461)', () => {
  test('is a labelled textarea with no resize handle that grows from 3 lines to maxRows, then scrolls', () => {
    const wrapper = inModal(() => h(Textarea, { label: 'SEO meta description', modelValue: 'Hand-built', maxRows: 6 }))
    const textarea = wrapper.get<HTMLTextAreaElement>('textarea')

    expect(document.querySelector(`label[for="${textarea.attributes('id')}"]`)?.textContent).toBe('SEO meta description')
    expect(textarea.classes()).toEqual(expect.arrayContaining(['cwa:resize-none', 'cwa:[field-sizing:content]']))
    expect(textarea.element.style.minHeight).toBe('5rem')
    expect(textarea.element.style.maxHeight).toBe('8.75rem')
    expect(textarea.element.value).toBe('Hand-built')
  })

  test('the counter reads the length against maxlength and is linked to the textarea', () => {
    const wrapper = inModal(() => h(Textarea, { label: 'Description', modelValue: 'Hand-built kitchens', maxlength: 160, counter: true }))
    const counter = wrapper.get('[data-testid="textarea-counter"]')

    expect(counter.text()).toBe('19 / 160')
    expect(wrapper.get('textarea').attributes('aria-describedby')).toContain(counter.attributes('id'))
  })

  test('v-model emits what is typed', async () => {
    const value = ref('a')
    const wrapper = inModal(() => h(Textarea, { 'label': 'Notes', 'modelValue': value.value, 'onUpdate:modelValue': (next: string) => (value.value = next) }))

    await wrapper.get('textarea').setValue('abc')

    expect(value.value).toBe('abc')
  })

  test('in a modal, its unsaved marker and an error below come from the field state', async () => {
    const model = { field: 'metaDescription', model: ref('x'), remoteChange: ref(undefined), state: ref({ status: 'error', waiting: false, slow: false, error: { kind: 'violation', message: 'Use 160 characters or fewer.' } }) }
    const wrapper = inModal(() => h(Textarea, { label: 'Description', model }), ['metaDescription'])

    expect(wrapper.find('[data-testid="field-unsaved"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="field-error"]').text()).toBe('Use 160 characters or fewer.')
    expect(wrapper.get('textarea').attributes('aria-invalid')).toBe('true')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('in a manager tab it renders nothing and warns once in development, naming the inline editor for multi-line text', () => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
    const wrapper = mount(defineComponent({
      setup() {
        provide(managerTabKey, { iri: ref('/component/x'), register: () => {} })
        return () => [h(Textarea, { label: 'Notes', modelValue: 'x' }), h(Textarea, { label: 'Intro', modelValue: 'y' })]
      },
    }))

    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('useCwaInlineEditor'))
    warn.mockRestore()
  })

  test.each([
    ['on a page, with no manager tab', false, false],
    ['in a dialog', false, true],
    ['in a dialog opened from a manager tab', true, true],
  ])('%s it renders and never warns', (_, inTab, onSurface) => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
    const wrapper = mount(defineComponent({
      setup() {
        inTab && provide(managerTabKey, { iri: ref('/component/x'), register: () => {} })
        onSurface && provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })
        return () => h(Textarea, { label: 'Notes', modelValue: 'x' })
      },
    }))

    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  test('outside development it never warns', () => {
    vi.stubEnv('DEV', false)
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
    mount(defineComponent({
      setup() {
        provide(managerTabKey, { iri: ref('/component/x'), register: () => {} })
        return () => h(Textarea, { label: 'Notes', modelValue: 'x' })
      },
    }))

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
    vi.unstubAllEnvs()
  })

  test('draws its focus ring when focused from the keyboard', () => {
    const wrapper = inModal(() => h(Textarea, { label: 'Description', modelValue: '' }))

    expect(drawsFocusRing(wrapper.get('textarea').classes())).toBe(true)
  })

  test('disabled, it takes the shared disabled look', () => {
    const look = (disabled: boolean) => inModal(() => h(Textarea, { label: 'Intro', modelValue: '', placeholder: 'Intro', disabled })).get('textarea').classes()
    const disabled = look(true)
    const enabled = look(false)

    expect(disabled).toEqual(expect.arrayContaining([...fieldDisabled.split(' '), placeholderLook(true)]))
    expect(enabled.filter(name => fieldDisabled.split(' ').includes(name))).toEqual([])
    expect(enabled).toContain(placeholderLook(false))
  })
})
