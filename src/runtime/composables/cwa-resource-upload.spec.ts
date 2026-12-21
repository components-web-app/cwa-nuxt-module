// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach } from 'vitest'
import { computed, effectScope, nextTick, ref } from 'vue'
import { useCwaResourceUpload } from '#cwa/composables/cwa-resource-upload'
import { heldUpload, holdUpload } from '#cwa/admin/saving/held-uploads'
import type Cwa from '#cwa/cwa'

const mockUpdateResource = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockGetResource = vi.hoisted(() => vi.fn())
const mockEndpointUpload = vi.hoisted(() => ({ value: '/resources/1/upload' }))
const mockEndpointDelete = vi.hoisted(() => ({ value: '/resources/1' }))
const mockModuleUploadConfig = vi.hoisted(() => ({ value: undefined as undefined | { image?: Record<string, unknown> } }))
const mockDownscaleImageFile = vi.hoisted(() => vi.fn(async (file: File) => file))
const mockBrowserDeps = vi.hoisted(() => ({ decode: () => undefined }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: { config: {}, _context: {} } }),
}))
const mockCwa = await vi.hoisted(async () => ({
  services: new (await import('#cwa/cwa-services')).CwaServices(),
  fetchResource: vi.fn(async () => undefined),
  resources: { getResource: (iri: string) => mockGetResource(iri) },
  resourcesManager: { updateResource: (...args: unknown[]) => mockUpdateResource(...args) },
  get uploadConfig() {
    return mockModuleUploadConfig.value
  },
}))
vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => mockCwa,
}))

vi.mock('#cwa/composables/internal/image-downscale', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#cwa/composables/internal/image-downscale')>()
  return {
    ...actual,
    downscaleImageFile: mockDownscaleImageFile,
    createBrowserImageDownscaleDeps: () => mockBrowserDeps,
  }
})

let endpointCallCount = 0
vi.mock('#cwa/composables/cwa-resource-endpoint', () => ({
  useCwaResourceEndpoint: () => {
    endpointCallCount++
    return { endpoint: endpointCallCount % 2 === 1 ? mockEndpointUpload : mockEndpointDelete }
  },
}))

vi.mock('vuejs-confirm-dialog', () => ({
  install: vi.fn(),
  createConfirmDialog: vi.fn(() => ({
    reveal: vi.fn().mockResolvedValue({ isCanceled: false }),
  })),
}))

const stateWrites = vi.hoisted(() => ({
  started: vi.fn(),
  settled: vi.fn(),
  cleared: vi.fn(),
  retryWrite: vi.fn(),
}))
vi.mock('#cwa/resources/field-state-writer', () => ({
  writeFieldStates: (write: (states: typeof stateWrites) => void) => write(stateWrites),
}))

vi.mock('#cwa/templates/components/core/ui/Confirm.vue', () => ({
  default: {},
}))

describe('useCwaResourceUpload', () => {
  const iri = computed(() => '/resources/1')

  beforeEach(() => {
    endpointCallCount = 0
    vi.clearAllMocks()
    mockGetResource.mockReturnValue(ref(undefined))
    mockModuleUploadConfig.value = undefined
    mockDownscaleImageFile.mockImplementation(async (file: File) => file)
  })

  describe('initial state', () => {
    test('updating is false initially', () => {
      const { updating } = useCwaResourceUpload(iri)
      expect(updating.value).toBe(false)
    })

    test('fileExists is false when no file data in store', () => {
      const { fileExists } = useCwaResourceUpload(iri)
      expect(fileExists.value).toBe(false)
    })

    test('fileExists is true when resource has file data', () => {
      mockGetResource.mockReturnValue(ref({
        data: { _metadata: { mediaObjects: { file: [{ formattedFileSize: '1.2 MB' }] } } },
      }))
      const { fileExists } = useCwaResourceUpload(iri)
      expect(fileExists.value).toBe(true)
    })

    test('file updates reactively when file data changes', async () => {
      const resourceRef = ref<any>(undefined)
      mockGetResource.mockReturnValue(resourceRef)
      const { file } = useCwaResourceUpload(iri)
      expect(file.value).toBeUndefined()
      resourceRef.value = { data: { _metadata: { mediaObjects: { file: [{ formattedFileSize: '2.4 MB' }] } } } }
      await nextTick()
      expect(file.value?.size).toBe('2.4 MB')
    })

    test('the upload no longer returns the old file field\'s bindings', () => {
      const upload = useCwaResourceUpload(iri) as Record<string, unknown>
      expect(upload.bind).toBeUndefined()
      expect(upload.filenameInputModel).toBeUndefined()
    })
  })

  describe('downloading the stored file', () => {
    const stored = (contentUrl: string, field = 'file') => mockGetResource.mockReturnValue(ref({ data: { _metadata: { mediaObjects: { [field]: [{ contentUrl, formattedFileSize: '2 MB' }] } } } }))

    test('uploads to the field and labels it from the options, defaulting to `file` and File', async () => {
      const picked = new File(['x'], 'book.epub')

      stored('https://api.test/product_files/1/download/file')
      const byDefault = useCwaResourceUpload(iri)
      expect(byDefault.file.value).toMatchObject({ name: 'File', downloadUrl: 'https://api.test/product_files/1/download/file?download=true' })
      await byDefault.handleInputChangeFile(picked)
      expect((mockUpdateResource.mock.calls[0]![0].data as FormData).get('file')).toBe(picked)

      stored('https://api.test/product_files/1/download/sample_file', 'sampleFile')
      const sample = useCwaResourceUpload(iri, { field: 'sampleFile', label: 'Sample' })
      expect(sample.file.value).toMatchObject({ name: 'Sample', downloadUrl: 'https://api.test/product_files/1/download/sample_file?download=true' })
      await sample.handleInputChangeFile(picked)
      const sent = mockUpdateResource.mock.calls[1]![0].data as FormData
      expect([sent.get('sampleFile'), sent.has('file')]).toEqual([picked, false])
    })

    test('it downloads the version being edited, live or draft', () => {
      mockEndpointUpload.value = '/resources/1/upload?published=true'
      stored('https://api.test/resources/1/download/file')

      expect(useCwaResourceUpload(iri).file.value?.downloadUrl).toBe('https://api.test/resources/1/download/file?published=true&download=true')
      mockEndpointUpload.value = '/resources/1/upload'
    })

    test.each([
      'https://cdn.test/books/my-book.epub?X-Signature=abc',
      'https://api.test/product_files/1/download/my-book.epub',
    ])('any other URL is left as it is, since a changed signed URL is refused: %s', (url) => {
      stored(url)

      expect(useCwaResourceUpload(iri).file.value).toMatchObject({ name: 'my-book.epub', downloadUrl: url })
    })

    test('a file not sent yet has no download', () => {
      const upload = useCwaResourceUpload(computed(() => undefined))
      upload.handleInputChangeFile(new File(['x'], 'a.pdf'))

      expect(upload.file.value?.downloadUrl).toBeUndefined()
    })
  })

  describe('a resource not created yet', () => {
    const book = () => new File(['book'], 'book.epub', { type: 'application/epub+zip' })

    test('keeps the chosen file without sending it, and Remove drops it without asking', async () => {
      const upload = useCwaResourceUpload(computed(() => undefined), { field: 'file' })
      await upload.handleInputChangeFile(book())

      expect(mockUpdateResource).not.toHaveBeenCalled()
      expect(upload.file.value).toMatchObject({ name: 'book.epub', size: '4 B' })
      await upload.handleInputDeleteFile()
      expect(upload.file.value).toBeUndefined()
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    const sentFiles = () => mockUpdateResource.mock.calls.map(([event]) => [event.iri, (event.data as FormData).get('file')])

    test('two forms never share a waiting file', async () => {
      const first = useCwaResourceUpload(computed(() => undefined))
      const second = useCwaResourceUpload(computed(() => undefined))
      await first.handleInputChangeFile(book())

      expect(second.file.value).toBeUndefined()
      expect(await second.sendTo('/product_files/1')).toBe(true)
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    test('a form that closed on its create still sends its file, and its preview is freed', async () => {
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:waiting'), revokeObjectURL: vi.fn() }))
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/3' })
      const scope = effectScope()
      const upload = scope.run(() => useCwaResourceUpload(computed(() => undefined)))!
      const file = book()
      await upload.handleInputChangeFile(file)

      scope.stop()
      expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:waiting')
      expect(await upload.sendTo('/product_files/3')).toBe(true)
      expect(sentFiles()).toEqual([['/product_files/3', file]])
      expect(URL.revokeObjectURL).toHaveBeenCalledTimes(vi.mocked(URL.createObjectURL).mock.calls.length)
    })

    test('a closed form\'s refused file answers false, and waits with Retry where the created resource is opened', async () => {
      const scope = effectScope()
      const upload = scope.run(() => useCwaResourceUpload(computed(() => undefined)))!
      await upload.handleInputChangeFile(book())
      scope.stop()

      expect(await upload.sendTo('/product_files/4')).toBe(false)
      expect(useCwaResourceUpload(computed(() => '/product_files/4')).file.value?.name).toBe('book.epub')
    })

    test('sendTo after a failed one sends the same file again', async () => {
      const upload = useCwaResourceUpload(computed(() => undefined))
      const file = book()
      await upload.handleInputChangeFile(file)

      expect(await upload.sendTo('/product_files/5')).toBe(false)
      expect(await upload.sendTo('/product_files/5')).toBe(false)
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/5' })
      expect(await upload.sendTo('/product_files/5')).toBe(true)
      expect(sentFiles()).toEqual(Array(3).fill(['/product_files/5', file]))
      expect(await upload.sendTo('/product_files/5')).toBe(true)
      expect(mockUpdateResource).toHaveBeenCalledTimes(3)
    })

    test('a file chosen after a failed sendTo replaces the one waiting, so the old one is never sent over it', async () => {
      const created = ref<string>()
      const upload = useCwaResourceUpload(computed(() => created.value))
      await upload.handleInputChangeFile(book())
      await upload.sendTo('/product_files/6')
      created.value = '/product_files/6'
      const second = new File(['second'], 'second.epub')

      await upload.handleInputChangeFile(second)
      expect(upload.file.value?.name).toBe('second.epub')
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/6' })
      expect(await upload.sendTo('/product_files/6')).toBe(true)
      expect(sentFiles().slice(1)).toEqual(Array(2).fill(['/product_files/6', second]))
      expect(await upload.sendTo('/product_files/6')).toBe(true)
      expect(mockUpdateResource).toHaveBeenCalledTimes(3)
    })

    test('a form that takes the created IRI before sendTo still sends its file', async () => {
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/7' })
      const created = ref<string>()
      const upload = useCwaResourceUpload(computed(() => created.value))
      const file = book()
      await upload.handleInputChangeFile(file)
      created.value = '/product_files/7'
      await nextTick()

      expect(await upload.sendTo('/product_files/7')).toBe(true)
      expect(sentFiles()).toEqual([['/product_files/7', file]])
    })

    test('Retry after a failed sendTo never sends again to a resource the form showed before', async () => {
      const shown = ref<string | undefined>('/product_files/11')
      const upload = useCwaResourceUpload(computed(() => shown.value))
      await upload.handleInputChangeFile(new File(['x'], 'earlier.epub'))
      shown.value = undefined
      const file = book()
      await upload.handleInputChangeFile(file)
      await upload.sendTo('/product_files/12')
      shown.value = '/product_files/12'
      await upload.retry()

      expect(sentFiles().slice(1)).toEqual(Array(2).fill(['/product_files/12', file]))
    })

    test('a form that shows an existing resource and goes back to Add has dropped the file', async () => {
      const shown = ref<string>()
      const upload = useCwaResourceUpload(computed(() => shown.value))
      await upload.handleInputChangeFile(book())
      shown.value = '/product_files/8'
      expect(upload.file.value).toBeUndefined()
      shown.value = undefined

      expect(upload.file.value).toBeUndefined()
      expect(await upload.sendTo('/product_files/9')).toBe(true)
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    test.each(['reset', 'handleInputDeleteFile'] as const)('%s drops the waiting file, so sendTo has nothing to send', async (drop) => {
      const upload = useCwaResourceUpload(computed(() => undefined))
      await upload.handleInputChangeFile(book())
      await upload[drop]()

      expect(upload.file.value).toBeUndefined()
      expect(await upload.sendTo('/product_files/1')).toBe(true)
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    test.each(['open', 'closed'])('sendTo waits for an image still being downscaled, with the form %s', async (form) => {
      const smaller = new File(['1'], 'cover.jpg', { type: 'image/jpeg' })
      let finish = (_file: File) => {}
      mockDownscaleImageFile.mockReturnValueOnce(new Promise<File>((resolve) => {
        finish = resolve
      }))
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/10' })
      const scope = effectScope()
      const created = ref<string>()
      const upload = scope.run(() => useCwaResourceUpload(computed(() => created.value)))!
      upload.handleInputChangeFile(new File(['12345'], 'cover.jpg', { type: 'image/jpeg' }))
      created.value = '/product_files/10'
      form === 'closed' && scope.stop()
      const sent = upload.sendTo('/product_files/10')
      finish(smaller)

      expect(await sent).toBe(true)
      expect(sentFiles()).toEqual([['/product_files/10', smaller]])
      expect(upload.updating.value).toBe(false)
    })

    test('a form closed while its image is downscaled makes no preview nothing would free', async () => {
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:late'), revokeObjectURL: vi.fn() }))
      const scope = effectScope()
      const upload = scope.run(() => useCwaResourceUpload(computed(() => undefined)))!
      const choosing = upload.handleInputChangeFile(book())
      scope.stop()
      await choosing

      expect(URL.createObjectURL).not.toHaveBeenCalled()
    })

    test('sendTo loads the created resource, so a refusal shows on its field, and sends it the file', async () => {
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/1' })
      const upload = useCwaResourceUpload(computed(() => undefined))
      await upload.handleInputChangeFile(book())

      expect(await upload.sendTo('/product_files/1')).toBe(true)
      expect(mockCwa.fetchResource).toHaveBeenCalledExactlyOnceWith({ path: '/product_files/1', shallowFetch: true })
      expect(mockUpdateResource).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ iri: '/product_files/1', endpoint: '/product_files/1/upload' }))
      expect(upload.file.value).toBeUndefined()
      expect(upload.updating.value).toBe(false)
    })

    test('a refused file waits on the created resource, where Retry sends it again', async () => {
      const created = ref<string>()
      const upload = useCwaResourceUpload(computed(() => created.value))
      await upload.handleInputChangeFile(book())

      expect(await upload.sendTo('/product_files/2')).toBe(false)
      created.value = '/product_files/2'
      expect(upload.file.value?.name).toBe('book.epub')
      mockUpdateResource.mockResolvedValueOnce({ '@id': '/product_files/2' })
      await upload.retry()
      expect(mockUpdateResource).toHaveBeenCalledTimes(2)
      expect(upload.file.value).toBeUndefined()
    })

    test('with no file chosen sendTo sends nothing', async () => {
      expect(await useCwaResourceUpload(computed(() => undefined)).sendTo('/product_files/1')).toBe(true)
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })
  })

  describe('handleInputChangeFile', () => {
    test('does nothing when no file provided', async () => {
      const { handleInputChangeFile } = useCwaResourceUpload(iri)
      await handleInputChangeFile(undefined)
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    test('calls updateResource with FormData when file and iri provided', async () => {
      const { handleInputChangeFile } = useCwaResourceUpload(iri)
      const file = new File(['content'], 'test.png', { type: 'image/png' })
      await handleInputChangeFile(file)
      expect(mockUpdateResource).toHaveBeenCalledWith(
        expect.objectContaining({
          iri: '/resources/1',
          data: expect.any(FormData),
          headers: { accept: '*/*' },
        }),
      )
    })

    test('sets updating to false after completion', async () => {
      const { handleInputChangeFile, updating } = useCwaResourceUpload(iri)
      const file = new File([''], 'test.png')
      await handleInputChangeFile(file)
      expect(updating.value).toBe(false)
    })
  })

  describe('image downscaling (#335)', () => {
    const uploadedFile = async (upload: ReturnType<typeof useCwaResourceUpload>, file: File) => {
      await upload.handleInputChangeFile(file)
      return (mockUpdateResource.mock.calls[0]![0].data as FormData).get('file')
    }

    test('the downscaled file is uploaded in place of the one the admin picked', async () => {
      const picked = new File(['x'.repeat(5000)], 'photo.jpg', { type: 'image/jpeg' })
      const downscaled = new File(['x'], 'photo.jpg', { type: 'image/jpeg' })
      mockDownscaleImageFile.mockResolvedValue(downscaled)
      expect(await uploadedFile(useCwaResourceUpload(iri), picked)).toBe(downscaled)
      expect(mockDownscaleImageFile).toHaveBeenCalledWith(picked, expect.anything(), mockBrowserDeps)
    })

    test('the downscaler is given the built-in defaults when nothing is configured', async () => {
      await useCwaResourceUpload(iri).handleInputChangeFile(new File([''], 'photo.jpg', { type: 'image/jpeg' }))
      expect(mockDownscaleImageFile).toHaveBeenCalledWith(expect.anything(), {
        enabled: true,
        thresholdEdge: 2560,
        thresholdPixels: 20000000,
        maxEdge: 2560,
        maxPixels: 20000000,
        quality: 0.85,
      }, mockBrowserDeps)
    })

    test('the module default is applied to every field', async () => {
      mockModuleUploadConfig.value = { image: { maxEdge: 1920 } }
      await useCwaResourceUpload(iri).handleInputChangeFile(new File([''], 'photo.jpg', { type: 'image/jpeg' }))
      expect(mockDownscaleImageFile.mock.calls[0]![1]).toMatchObject({ maxEdge: 1920, thresholdEdge: 2560 })
    })

    test('the module default switches it off for every field', async () => {
      mockModuleUploadConfig.value = { image: { enabled: false } }
      await useCwaResourceUpload(iri).handleInputChangeFile(new File([''], 'photo.jpg', { type: 'image/jpeg' }))
      expect(mockDownscaleImageFile.mock.calls[0]![1]).toMatchObject({ enabled: false })
    })

    test('passes `imageDownscale` from the options to the downscale', async () => {
      mockModuleUploadConfig.value = { image: { maxEdge: 1920 } }
      const upload = useCwaResourceUpload(iri, { imageDownscale: { maxEdge: 4096 } })
      await upload.handleInputChangeFile(new File([''], 'photo.jpg', { type: 'image/jpeg' }))
      expect(mockDownscaleImageFile.mock.calls[0]![1]).toMatchObject({ maxEdge: 4096 })
    })

    test('a field that must keep originals can switch it off on its own', async () => {
      const upload = useCwaResourceUpload(iri, { field: 'download', imageDownscale: { enabled: false } })
      await upload.handleInputChangeFile(new File([''], 'photo.jpg', { type: 'image/jpeg' }))
      expect(mockDownscaleImageFile.mock.calls[0]![1]).toMatchObject({ enabled: false })
    })
  })

  describe('handleInputDeleteFile', () => {
    test('does nothing when fileExists is false', async () => {
      const { handleInputDeleteFile } = useCwaResourceUpload(iri)
      await handleInputDeleteFile()
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    test('calls updateResource with null filename on confirm', async () => {
      mockGetResource.mockReturnValue(ref({
        data: { _metadata: { mediaObjects: { file: [{ formattedFileSize: '1.2 MB' }] } } },
      }))
      const { handleInputDeleteFile } = useCwaResourceUpload(iri)
      await handleInputDeleteFile()
      expect(mockUpdateResource).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { file: null },
        }),
      )
    })

    test('fileExists reflects store state after delete', async () => {
      const resourceRef = ref<any>({
        data: { _metadata: { mediaObjects: { file: [{ formattedFileSize: '1.2 MB' }] } } },
      })
      mockGetResource.mockReturnValue(resourceRef)
      mockUpdateResource.mockImplementation(async () => {
        resourceRef.value = { data: { _metadata: { mediaObjects: {} } } }
      })
      const { handleInputDeleteFile, fileExists } = useCwaResourceUpload(iri)
      expect(fileExists.value).toBe(true)
      await handleInputDeleteFile()
      expect(fileExists.value).toBe(false)
    })

    test('asks in the kit confirm, naming the file\'s display type', async () => {
      mockGetResource.mockReturnValue(ref({
        data: { _metadata: { mediaObjects: { file: [{ formattedFileSize: '1.2 MB' }] } } },
      }))
      const reveal = vi.fn().mockResolvedValue({ isCanceled: true })
      const { createConfirmDialog } = await import('vuejs-confirm-dialog')
      vi.mocked(createConfirmDialog).mockReturnValue({ reveal } as any)
      const { handleInputDeleteFile } = useCwaResourceUpload(iri, { label: 'Image' })
      await handleInputDeleteFile()
      expect(reveal).toHaveBeenCalledWith({ title: 'Delete this image?', lines: [{ text: 'This can\'t be undone.', emphasis: 'danger' }], keep: 'Don\'t delete', go: 'Permanently delete' })
    })

    test('does not call updateResource when dialog is cancelled', async () => {
      const { createConfirmDialog } = await import('vuejs-confirm-dialog')
      vi.mocked(createConfirmDialog).mockReturnValue({
        reveal: vi.fn().mockResolvedValue({ isCanceled: true }),
      } as any)
      const { handleInputDeleteFile } = useCwaResourceUpload(iri)
      await handleInputDeleteFile()
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })
  })

  describe('two-field independence (file + preview on one resource)', () => {
    const withBoth = () => ref<any>({
      data: { _metadata: { mediaObjects: {
        file: [{ formattedFileSize: '1 MB' }],
        preview: [{ formattedFileSize: '2 MB' }],
      } } },
    })

    test('each field reads its own mediaObjects key', () => {
      mockGetResource.mockReturnValue(withBoth())
      const file = useCwaResourceUpload(iri, { field: 'file' })
      const preview = useCwaResourceUpload(iri, { field: 'preview' })
      expect(file.file.value?.size).toBe('1 MB')
      expect(preview.file.value?.size).toBe('2 MB')
    })

    test('a full-resource update keeping both keys leaves the other field intact', async () => {
      const resourceRef = withBoth()
      mockGetResource.mockReturnValue(resourceRef)
      const file = useCwaResourceUpload(iri, { field: 'file' })
      const preview = useCwaResourceUpload(iri, { field: 'preview' })
      resourceRef.value = {
        data: { _metadata: { mediaObjects: {
          file: [{ formattedFileSize: '9 MB' }],
          preview: [{ formattedFileSize: '2 MB' }],
        } } },
      }
      await nextTick()
      expect(file.file.value?.size).toBe('9 MB')
      expect(preview.file.value?.size).toBe('2 MB')
    })
  })

  describe('the file field\'s own save state (#460)', () => {
    function answering(outcome: { resource?: unknown, error?: unknown }) {
      mockUpdateResource.mockImplementation(async (event: { iri?: string, onRequest?: (iri: string, done: Promise<unknown>) => void }) => {
        event.onRequest?.('/resources/1', Promise.resolve(outcome))
        return outcome.resource
      })
    }

    test('an upload writes saving and then its outcome to the field state of its own field', async () => {
      const entry = { data: { '@id': '/resources/1', '_metadata': {} }, fieldStates: { image: { status: 'saved', waiting: false, slow: false } } }
      mockGetResource.mockReturnValue(ref(entry))
      answering({ resource: { '@id': '/resources/1' } })
      const upload = useCwaResourceUpload(iri, { field: 'image' })

      await upload.handleInputChangeFile(new File(['x'], 'a.png', { type: 'image/png' }))
      await Promise.resolve()

      expect(stateWrites.started).toHaveBeenCalledWith(mockCwa, '/resources/1', ['image'])
      expect(stateWrites.settled).toHaveBeenCalledWith(mockCwa, '/resources/1', ['image'], { '@id': '/resources/1' }, undefined)
      expect(upload.state.value.status).toBe('saved')
    })

    test('Retry sends the same downscaled file again, without downscaling it twice', async () => {
      mockGetResource.mockReturnValue(ref({ data: { '@id': '/resources/1', '_metadata': {} } }))
      answering({ error: { statusCode: 500 } })
      const upload = useCwaResourceUpload(iri)
      await upload.handleInputChangeFile(new File(['x'], 'a.png', { type: 'image/png' }))

      await upload.retry()

      expect(mockDownscaleImageFile).toHaveBeenCalledTimes(1)
      expect(mockUpdateResource).toHaveBeenCalledTimes(2)
      const [first, second] = mockUpdateResource.mock.calls.map(([event]) => (event.data as FormData).get('file'))
      expect(second).toBe(first)
    })

    test('Reset clears the field state and sends nothing', async () => {
      const entry = { data: { '@id': '/resources/1', '_metadata': {} } }
      mockGetResource.mockReturnValue(ref(entry))
      const upload = useCwaResourceUpload(iri)

      await upload.reset()
      await upload.retry()

      expect(stateWrites.cleared).toHaveBeenCalledWith(mockCwa, '/resources/1', 'file')
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })

    test('names the stored file from its URL with its size', () => {
      mockGetResource.mockReturnValue(ref({ data: { _metadata: { mediaObjects: { file: [{ contentUrl: '/files/workshop%20bench.jpg?x=1', formattedFileSize: '240 KB', mimeType: 'image/jpeg' }] } } } }))
      const upload = useCwaResourceUpload(iri)

      expect(upload.file.value).toEqual({ name: 'workshop bench.jpg', size: '240 KB', url: '/files/workshop%20bench.jpg?x=1', downloadUrl: '/files/workshop%20bench.jpg?x=1', mimeType: 'image/jpeg' })
    })
  })
  describe('a component not added yet holds its file until it is added (#461)', () => {
    const NEW = computed(() => '__new__')
    const adding = { endpoint: '/component/images', isPublishable: true }

    beforeEach(() => {
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:held'), revokeObjectURL: vi.fn() }))
      mockGetResource.mockReturnValue(ref({ data: { '@id': '__new__', '_metadata': { persisted: false, adding } } }))
    })

    test('a chosen file is held, not sent, and shown with a preview from the browser\'s copy', async () => {
      const upload = useCwaResourceUpload(NEW, { field: 'image', label: 'Image' })

      await upload.handleInputChangeFile(new File(['12345'], 'bench.jpg', { type: 'image/jpeg' }))

      expect(mockUpdateResource).not.toHaveBeenCalled()
      expect(upload.fileExists.value).toBe(true)
      expect(upload.file.value).toEqual({ name: 'bench.jpg', size: '5 B', url: 'blob:held', mimeType: 'image/jpeg' })
      expect(heldUpload(mockCwa as unknown as Cwa, '__new__', 'image')?.file.name).toBe('bench.jpg')
    })

    test('the held file is the downscaled one', async () => {
      const smaller = new File(['1'], 'bench.jpg', { type: 'image/jpeg' })
      mockDownscaleImageFile.mockResolvedValueOnce(smaller)
      const upload = useCwaResourceUpload(NEW, { field: 'image' })

      await upload.handleInputChangeFile(new File(['12345'], 'bench.jpg', { type: 'image/jpeg' }))

      expect(heldUpload(mockCwa as unknown as Cwa, '__new__', 'image')?.file).toBe(smaller)
    })

    test('removing a held file asks nothing, sends nothing and frees its preview', async () => {
      const upload = useCwaResourceUpload(NEW, { field: 'image' })
      await upload.handleInputChangeFile(new File(['1'], 'bench.jpg', { type: 'image/jpeg' }))

      await upload.handleInputDeleteFile()

      expect(mockUpdateResource).not.toHaveBeenCalled()
      expect(upload.fileExists.value).toBe(false)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:held')
    })

    test('a file held for an earlier unadded component is not shown on the next one', async () => {
      const upload = useCwaResourceUpload(NEW, { field: 'image' })
      await upload.handleInputChangeFile(new File(['1'], 'bench.jpg', { type: 'image/jpeg' }))

      mockGetResource.mockReturnValue(ref({ data: { '@id': '__new__', '_metadata': { persisted: false, adding: { ...adding } } } }))

      expect(useCwaResourceUpload(NEW, { field: 'image' }).fileExists.value).toBe(false)
    })

    test('Retry on an added component whose held upload failed sends the held file to it', async () => {
      mockGetResource.mockReturnValue(ref({ data: { '@id': '/resources/1', '_metadata': {} } }))
      const held = new File(['1'], 'bench.jpg', { type: 'image/jpeg' })
      holdUpload(mockCwa as unknown as Cwa, '/resources/1', 'image', held)
      const upload = useCwaResourceUpload(iri, { field: 'image' })

      expect(upload.file.value?.name).toBe('bench.jpg')
      await upload.retry()

      expect(mockUpdateResource).toHaveBeenCalledOnce()
      expect(mockUpdateResource.mock.calls[0]![0]).toMatchObject({ iri: '/resources/1', endpoint: '/resources/1/upload' })
      expect((mockUpdateResource.mock.calls[0]![0].data as FormData).get('image')).toBe(held)
    })

    test('choosing a file for a component not added yet clears the error a refused Add put on its field (#461)', async () => {
      const entry = { data: { '@id': '__new__', '_metadata': { persisted: false, adding } } }
      mockGetResource.mockReturnValue(ref(entry))
      const upload = useCwaResourceUpload(NEW, { field: 'image' })

      await upload.handleInputChangeFile(new File(['1'], 'bench.jpg', { type: 'image/jpeg' }))

      expect(stateWrites.cleared).toHaveBeenCalledExactlyOnceWith(mockCwa, NEW.value, 'image')
    })

    test('Retry with no file to send runs again the write the API refused for this field (#461)', async () => {
      const entry = { data: { '@id': '/resources/1', '_metadata': {} } }
      mockGetResource.mockReturnValue(ref(entry))
      const upload = useCwaResourceUpload(iri, { field: 'poster' })

      await upload.retry()

      expect(stateWrites.retryWrite).toHaveBeenCalledExactlyOnceWith(mockCwa, '/resources/1', 'poster')
      expect(mockUpdateResource).not.toHaveBeenCalled()
    })
  })
})
