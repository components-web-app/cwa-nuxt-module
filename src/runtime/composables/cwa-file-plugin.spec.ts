// @vitest-environment happy-dom

import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { ref, computed, reactive, useTemplateRef } from 'vue'
import { flushPromises } from '@vue/test-utils'
import * as cwaFileModule from '#cwa/composables/internal/cwa-file'
import { withFile } from '#cwa/composables/cwa-file-plugin'
import { CwaServices } from '#cwa/cwa-services'

vi.mock('vue', async () => {
  const mod = await vi.importActual<typeof import('vue')>('vue')
  return { ...mod, useTemplateRef: vi.fn(() => ref(null)) }
})

vi.mock('#cwa/composables/internal/cwa-file', () => ({
  useCwaFile: vi.fn(() => ({
    contentUrl: computed(() => '/mock.jpg'),
    displayMedia: computed(() => undefined),
    srcset: computed(() => '/mock-500.jpg 500w, /mock.jpg 1000w'),
    handleLoad: vi.fn(),
    loaded: ref(false),
  })),
}))

const loads = vi.hoisted(() => ({ count: 0 }))

vi.mock('#cwa/utils/lazy-import', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#cwa/utils/lazy-import')>()
  return {
    lazyImport: <T>(importer: () => Promise<T>) => {
      const real = actual.lazyImport(importer)
      return {
        get loaded() {
          return real.loaded
        },
        load: () => {
          loads.count++
          return real.load()
        },
      }
    },
  }
})
vi.mock('#cwa/resources/field-state-writer', () => ({ writeFieldStates: vi.fn() }))

describe('withFile', () => {
  function makeCtx(resourceValue: any = undefined) {
    return {
      iri: ref('/image/1'),
      resource: ref(resourceValue),
      $cwa: { admin: { isEditing: false } } as any,
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(cwaFileModule.useCwaFile).mockReturnValue({
      contentUrl: computed(() => '/mock.jpg'),
      displayMedia: computed(() => undefined),
      srcset: computed(() => '/mock-500.jpg 500w, /mock.jpg 1000w'),
      handleLoad: vi.fn(),
      loaded: ref(false),
    })
  })

  test('exposes the field under a `files` map keyed by fileProp (default "file")', () => {
    const { files } = withFile()(makeCtx())
    expect(Object.keys(files)).toEqual(['file'])
    expect(files.file!.contentUrl).toBe('/mock.jpg')
  })

  test('exposes srcset as a plain string, not a ref', () => {
    const { files } = withFile()(makeCtx())
    expect(files.file!.srcset).toBe('/mock-500.jpg 500w, /mock.jpg 1000w')
  })

  test('keys the entry by a custom fileProp', () => {
    const { files } = withFile({ fileProp: 'heroImage' })(makeCtx())
    expect(Object.keys(files)).toEqual(['heroImage'])
    expect(files.heroImage!.contentUrl).toBe('/mock.jpg')
  })

  test('passes mediaObjects computed from resource._metadata through to useCwaFile', () => {
    const mediaObjects = { file: [{ contentUrl: '/img.jpg', fileSize: 100, mimeType: 'image/jpeg', formattedFileSize: '100B' }] }
    withFile()(makeCtx({ data: { _metadata: { mediaObjects } } }))
    const passed = vi.mocked(cwaFileModule.useCwaFile).mock.calls[0]![1]
    expect(passed.mediaObjects.value).toEqual(mediaObjects)
  })

  test('mediaObjects is an empty object when the resource has no data', () => {
    withFile()(makeCtx())
    const passed = vi.mocked(cwaFileModule.useCwaFile).mock.calls[0]![1]
    expect(passed.mediaObjects.value).toEqual({})
  })

  test('passes iri and fileOps through to useCwaFile', () => {
    const imageRef = ref(null) as any
    withFile({ imagineFilterName: 'thumbnail', imageRef })(makeCtx())
    expect(cwaFileModule.useCwaFile).toHaveBeenCalledWith(
      expect.objectContaining({ value: '/image/1' }),
      expect.objectContaining({ imagineFilterName: 'thumbnail', imageRef }),
    )
  })

  test('never registers a template ref implicitly', () => {
    withFile({ fileProp: 'heroImage' })(makeCtx())
    expect(vi.mocked(useTemplateRef)).not.toHaveBeenCalled()
    const passed = vi.mocked(cwaFileModule.useCwaFile).mock.calls[0]![1]
    expect(passed.imageRef).toBeUndefined()
  })
})

describe('withFile with an upload held for a component not added yet', () => {
  const adding = {}
  const store = reactive<Record<string, any>>({})

  async function setup(isEditing: boolean) {
    vi.resetModules()
    loads.count = 0
    store.__new__ = { data: { '@id': '__new__', '_metadata': { persisted: false, adding } } }
    const admin = reactive({ isEditing })
    const $cwa = { admin, resources: { getResource: (iri: string) => computed(() => store[iri]) }, services: new CwaServices() } as any
    const { withFile: plugin } = await import('#cwa/composables/cwa-file-plugin')
    const { files } = plugin()({ iri: ref('__new__'), resource: computed(() => store.__new__), $cwa })
    await vi.dynamicImportSettled()
    await flushPromises()
    return { files, $cwa, admin }
  }

  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:held'), revokeObjectURL: vi.fn() }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('in edit mode the page shows the held file as soon as it is held, and stops when it is removed', async () => {
    const { files, $cwa } = await setup(true)
    const { holdUpload, releaseUpload } = await import('#cwa/admin/saving/held-uploads')
    expect(files.file!.displayMedia).toBeUndefined()

    holdUpload($cwa, '__new__', 'file', new File(['x'], 'cat.png', { type: 'image/png' }))

    expect(files.file!.contentUrl).toBe('blob:held')
    expect(files.file!.displayMedia).toMatchObject({ contentUrl: 'blob:held', mimeType: 'image/png' })
    expect(files.file!.srcset).toBeUndefined()

    releaseUpload($cwa, '__new__', 'file')

    expect(files.file!.contentUrl).toBe('/mock.jpg')
    expect(files.file!.displayMedia).toBeUndefined()
  })

  test('a visitor never loads the held uploads, and an admin loads them on entering edit mode', async () => {
    const { admin } = await setup(false)
    expect(loads.count).toBe(0)

    admin.isEditing = true
    await flushPromises()
    await vi.dynamicImportSettled()

    expect(loads.count).toBe(1)
  })
})
