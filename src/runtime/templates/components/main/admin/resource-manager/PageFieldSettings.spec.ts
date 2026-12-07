// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ref } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import PageFieldSettings from './PageFieldSettings.vue'

const router = vi.hoisted(() => ({ replace: vi.fn(), currentRoute: { value: { meta: {} as Record<string, unknown> } } }))
vi.mock('vue-router', async importOriginal => ({ ...await importOriginal<typeof import('vue-router')>(), useRouter: () => router }))
vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => ({ resources: { getResource: (iri: string) => ref(iri.endsWith('stored') ? { data: { '@type': 'BlogArticleData' } } : undefined) } }),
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

  test('deleting the page leaves for the Pages list past the editing guard, unless the dialog already left', async () => {
    const dialog = modal({ iri: '/_/pages/a' })
    dialog.vm.$emit('reload')
    expect(router.replace).toHaveBeenCalledWith({ path: '/_cwa/pages', query: { cwa_force: 'true' } })

    router.replace.mockClear()
    router.currentRoute.value.meta = { cwa: { admin: true } }
    dialog.vm.$emit('reload')
    expect(router.replace).not.toHaveBeenCalled()
  })
})
