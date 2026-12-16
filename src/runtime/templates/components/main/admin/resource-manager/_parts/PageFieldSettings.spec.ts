// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ref } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import PageFieldSettings from './PageFieldSettings.vue'

const router = vi.hoisted(() => ({ replace: vi.fn(), currentRoute: { value: { meta: {} as Record<string, unknown> } } }))
vi.mock('vue-router', async importOriginal => ({ ...await importOriginal<typeof import('vue-router')>(), useRouter: () => router }))
const gone = new Set<string>()
const shown = [{ page: '/_/pages/parent' }, { page: '/_/pages/template', data: '/page_data/articles/shown' }]
vi.mock('#cwa/composables/public/cwa', () => ({
  useCwa: () => ({
    resources: {
      depthCount: ref(shown.length),
      pageIriAtDepth: (depth: number) => ref(shown[depth]!.page),
      pageDataIriAtDepth: (depth: number) => ref(shown[depth]!.data),
      getResource: (iri: string) => ref(gone.has(iri) || iri.endsWith('unloaded') ? undefined : { data: { '@type': 'BlogArticleData' } }),
    },
  }),
}))
vi.mock('#cwa/templates/components/core/admin/PageResourceAdminModal.vue', () => ({
  default: { name: 'PageModal', props: ['iri', 'resourceType', 'openTab', 'openField'], emits: ['close', 'reload'], template: '<div />' },
}))

enableAutoUnmount(afterEach)

const modal = (target: { iri: string, tab?: string, field?: string }) => mount(PageFieldSettings, { props: { target } }).findComponent({ name: 'PageModal' })

describe('PageFieldSettings (#540)', () => {
  test.each([
    [{ iri: '/_/pages/a', field: 'title' }, { resourceType: 'Page', openTab: 'details', openField: 'title' }],
    [{ iri: '/page_data/articles/stored', tab: 'formats' }, { resourceType: 'BlogArticleData', openTab: 'formats', openField: undefined }],
    [{ iri: '/page_data/articles/unloaded', field: 'title' }, { resourceType: undefined, openTab: 'details', openField: 'title' }],
  ])('%o opens the page dialog on its type, tab and field', (target, props) => {
    expect(modal(target).props()).toEqual({ iri: target.iri, ...props })
  })

  afterEach(() => {
    gone.clear()
    router.replace.mockClear()
    router.currentRoute.value.meta = {}
  })

  test('deleting a page that is not on screen stays on the page being edited', () => {
    gone.add('/_/pages/a')
    modal({ iri: '/_/pages/a' }).vm.$emit('reload')
    expect(router.replace).not.toHaveBeenCalled()
  })

  test.each(['/_/pages/parent', '/_/pages/template', '/page_data/articles/shown'])('deleting %s, which the page on screen needs, leaves for the Pages list past the editing guard, unless the dialog already left', (iri) => {
    const dialog = modal({ iri })
    gone.add(iri)
    dialog.vm.$emit('reload')
    expect(router.replace).toHaveBeenCalledWith({ path: '/_cwa/pages', query: { cwa_force: 'true' } })

    router.replace.mockClear()
    router.currentRoute.value.meta = { cwa: { admin: true } }
    dialog.vm.$emit('reload')
    expect(router.replace).not.toHaveBeenCalled()
  })
})
