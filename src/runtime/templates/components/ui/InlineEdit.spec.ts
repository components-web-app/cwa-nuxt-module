// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { consola } from 'consola'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import CwaUiInlineEdit from './InlineEdit.vue'

const internal = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }))
vi.mock('../core/ui/InlineEdit.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: ['model', 'label', 'placeholder', 'tag'],
      setup: (props) => {
        internal.props.push({ ...props })
        return () => h('span', { 'data-testid': 'internal-inline-edit' }, props.model.model.value)
      },
    }),
  }
})

enableAutoUnmount(afterEach)

afterEach(() => {
  internal.props = []
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function fieldModel(text: string): ResourceModelField<string> {
  return { model: ref(text), remoteChange: computed(() => undefined) }
}

const twoEditors = (model: ResourceModelField<string>) => defineComponent({
  setup: () => () => [h(CwaUiInlineEdit, { model, label: 'Title', placeholder: 'Add a title', tag: 'span' }), h(CwaUiInlineEdit, { model, label: 'Strapline' })],
})

describe('CwaUiInlineEdit, deprecated', () => {
  test('renders the internal InlineEdit with its props and warns once per app in development, naming CwaUiInlineText', () => {
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})
    const model = fieldModel('How we build')

    const wrapper = mount(twoEditors(model))

    expect(wrapper.findAll('[data-testid="internal-inline-edit"]').map(editor => editor.text())).toEqual(['How we build', 'How we build'])
    expect(internal.props[0]).toEqual({ model, label: 'Title', placeholder: 'Add a title', tag: 'span' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('CwaUiInlineEdit is deprecated and will be removed in the next alpha without further warning. Use CwaUiInlineText instead.')

    mount(twoEditors(model))
    expect(warn).toHaveBeenCalledTimes(2)
  })

  test('outside development it renders the internal InlineEdit and never warns', () => {
    vi.stubEnv('DEV', false)
    const warn = vi.spyOn(consola, 'warn').mockImplementation(() => {})

    const wrapper = mount(twoEditors(fieldModel('How we build')))

    expect(wrapper.findAll('[data-testid="internal-inline-edit"]')).toHaveLength(2)
    expect(warn).not.toHaveBeenCalled()
  })
})
