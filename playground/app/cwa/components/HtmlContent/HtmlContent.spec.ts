// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed } from 'vue'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import HtmlContent from './HtmlContent.vue'
import { vCwaHtml } from '#cwa/directives/cwa-html'

const isEditing = vi.hoisted(() => ({ value: false }))

mockNuxtImport('useCwaComponent', () => () => ({
  resource: computed(() => ({ data: { html: '<p>Body text</p>' } })),
  exposeMeta: {},
  $cwa: { admin: { isEditing: isEditing.value } },
}))

mockNuxtImport('useCwaHtmlContent', () => () => ({ vCwaHtml }))

afterEach(() => {
  isEditing.value = false
})

describe('playground HtmlContent', () => {
  test('renders the resource html and nothing else while the admin is not editing', () => {
    const wrapper = mount(HtmlContent, { props: { iri: '/component/html_contents/abc' } })

    expect(wrapper.get('article').element.children).toHaveLength(1)
    expect(wrapper.get('div.prose').html()).toContain('<p>Body text</p>')
  })

  test('renders the test editor alone for the html field while the admin is editing', () => {
    isEditing.value = true
    const wrapper = mount(HtmlContent, { props: { iri: '/component/html_contents/abc' }, global: { stubs: { TestEditor: { props: ['iri', 'field'], template: '<div data-testid="test-editor-stub" :data-iri="iri" :data-field="field" />' } } } })

    expect(wrapper.get('article').element.children).toHaveLength(1)
    expect(wrapper.get('[data-testid="test-editor-stub"]').attributes()).toMatchObject({ 'data-iri': '/component/html_contents/abc', 'data-field': 'html' })
  })
})
