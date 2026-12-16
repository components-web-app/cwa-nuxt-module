// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, effectScope, reactive, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { usePageDelete } from './page-delete-action'
import { fakeDialogForm } from '../../../../../../playground/app/kit/fake-dialog-form'
import * as cwaComposable from '#cwa/composables/public/cwa'

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  counts: vi.fn(),
  navigateTo: vi.fn(),
  notice: vi.fn(async (): Promise<string | undefined> => undefined),
}))

mockNuxtImport('navigateTo', () => mocks.navigateTo)
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => mocks.confirm }))
vi.mock('#cwa/admin/dialogs/resource-confirm', () => ({ editingNotice: mocks.notice }))
vi.mock('#cwa/admin/pages/page-delete', async (importOriginal) => {
  const original = await importOriginal<typeof import('#cwa/admin/pages/page-delete')>()
  return { ...original, fetchTemplateCounts: mocks.counts }
})

function setup(opts: { resource?: Record<string, any>, isPage?: boolean, isDisplayedPage?: boolean, parentPages?: Record<string, any>[], unsaved?: boolean, stored?: Record<string, any> } = {}) {
  const store = reactive<Record<string, any>>(opts.stored ?? {})
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: { getResource: (iri: string) => computed(() => store[iri] ? { data: store[iri] } : undefined) },
    getApiDocumentation: vi.fn(async () => ({ entrypoint: { blogArticleData: '/page_data/blog_article_datas' } })),
  }) as unknown as ReturnType<typeof cwaComposable.useCwa>)
  const resource = ref<Record<string, any> | undefined>(opts.resource ?? { '@id': '/_/pages/self', '@type': 'Page', 'reference': 'Home' })
  const form = fakeDialogForm({ reference: 'Home' })
  if (opts.unsaved) {
    form.local.reference = 'Changed'
  }
  form.discard = vi.fn()
  const deleteResource = vi.fn(async () => true)
  const scope = effectScope()
  const remove = scope.run(() => usePageDelete({
    resource,
    form,
    isPage: ref(opts.isPage ?? true),
    isDisplayedPage: ref(opts.isDisplayedPage ?? false),
    name: computed(() => resource.value?.reference ?? ''),
    title: ref('Untitled page'),
    parentPages: ref(opts.parentPages ?? []),
    dataTypes: ref([{ resourceClass: 'App\\Entity\\BlogArticleData' }]) as any,
    fqcnToEntrypointKey: (fqcn: string) => fqcn.split('\\').pop()!.replace(/^./, c => c.toLowerCase()),
    deleteResource,
  }))!
  return { remove, resource, form, deleteResource }
}

afterEach(() => {
  vi.restoreAllMocks()
  mocks.confirm.mockReset()
  mocks.counts.mockReset()
  mocks.navigateTo.mockReset()
  mocks.notice.mockReset()
})

describe('usePageDelete, deleting a page or page data from its dialog', () => {
  test('the sentence says what stays: the route kept at its path and nested pages', () => {
    const { remove } = setup({
      resource: { '@id': '/_/pages/self', 'reference': 'Home', 'route': '/_/routes/home' },
      stored: { '/_/routes/home': { path: '/home' } },
      parentPages: [{ '@id': '/_/pages/child', 'parentPage': '/_/pages/self' }],
    })
    expect(remove.deleteSentence.value).toContain('/home')
    expect(remove.deleteSentence.value).toMatch(/nested/i)
  })

  test('nothing to say leaves no sentence', () => {
    expect(setup().remove.deleteSentence.value).toBeUndefined()
  })

  test('a template\'s counts are read with every page data collection, and a static page\'s never are', async () => {
    mocks.counts.mockResolvedValue({ templatePages: 2, addresses: 1 })
    const { remove } = setup({ resource: { '@id': '/_/pages/self', 'reference': 'Home', 'isTemplate': true } })
    await remove.refreshCounts()
    expect(mocks.counts).toHaveBeenCalledWith(expect.anything(), '/_/pages/self', expect.any(Promise))
    expect(await mocks.counts.mock.calls[0]![2]).toEqual(['/page_data/blog_article_datas'])
    expect(remove.deleteSentence.value).toContain('2 pages built from this template are deleted too')
    await setup().remove.refreshCounts()
    expect(mocks.counts).toHaveBeenCalledTimes(1)
  })

  test('the confirm names the page, asks for its name to be typed, counts unsaved changes and names peers editing it', async () => {
    mocks.notice.mockResolvedValue('Ann is editing this.')
    mocks.confirm.mockResolvedValue(false)
    const { remove, deleteResource } = setup({ unsaved: true })
    const deleting = remove.deletePage()
    expect(remove.checkingDelete.value).toBe(true)
    await deleting
    expect(remove.checkingDelete.value).toBe(false)
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Delete “Home”?',
      go: 'Delete page',
      typed: { noun: 'page name', value: 'Home' },
      lines: expect.arrayContaining([{ text: 'Ann is editing this.' }, { text: 'Your 1 unsaved change is discarded too.' }]),
    }))
    expect(deleteResource).not.toHaveBeenCalled()
  })

  test('a page with no name is titled by the dialog and needs nothing typed', async () => {
    mocks.confirm.mockResolvedValue(false)
    const { remove } = setup({ resource: { '@id': '/_/pages/self', 'reference': '' } })
    await remove.deletePage()
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete “Untitled page”?', typed: undefined }))
  })

  test('a second click while checking does nothing', async () => {
    mocks.confirm.mockResolvedValue(false)
    const { remove } = setup()
    const first = remove.deletePage()
    await remove.deletePage()
    await first
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
  })

  test('confirmed, it deletes without asking again and discards the form', async () => {
    mocks.confirm.mockResolvedValue(true)
    const { remove, deleteResource, form } = setup()
    await remove.deletePage()
    expect(deleteResource).toHaveBeenCalledWith(undefined, expect.any(Function), true)
    await (deleteResource.mock.calls[0] as any[])[1]()
    expect(form.discard).toHaveBeenCalled()
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })

  test.each([
    [{ isPage: true }, { name: '_cwa-pages', query: { cwa_force: 'true' } }],
    [{ isPage: false, resource: { '@id': '/page_data/a', '@type': 'App\\Entity\\BlogArticleData', 'title': 'A' } }, { name: '_cwa-data-type', params: { type: 'blogArticleData' }, query: { cwa_force: 'true' } }],
    [{ isPage: false, resource: { '@id': '/page_data/a', 'title': 'A' } }, { name: '_cwa-data', query: { cwa_force: 'true' } }],
  ])('deleting the page on screen leaves for its list (%o)', async (opts, destination) => {
    mocks.confirm.mockResolvedValue(true)
    const { remove, deleteResource, form } = setup({ ...opts, isDisplayedPage: true })
    await remove.deletePage()
    await (deleteResource.mock.calls[0] as any[])[1]()
    await flushPromises()
    expect(form.discard).toHaveBeenCalled()
    expect(mocks.navigateTo).toHaveBeenCalledWith(destination)
  })
})
