// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, reactive } from 'vue'
import type Cwa from '#cwa/cwa'
import { heldMedia, holdUpload, moveHeldUploads, releaseUpload, whileAdding } from '#cwa/admin/saving/held-uploads'
import { CwaServices } from '#cwa/cwa-services'

vi.mock('#cwa/resources/field-state-writer', () => ({
  writeFieldStates: vi.fn(),
}))

function fakeCwa(store: Record<string, any>) {
  return { resources: { getResource: (iri: string) => computed(() => store[iri]) }, services: new CwaServices() } as unknown as Cwa
}

describe('held uploads', () => {
  let created = 0

  beforeEach(() => {
    created = 0
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:held-${++created}`), revokeObjectURL: vi.fn() }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('a held image is shown as media with its preview URL, size and type, until it is released', () => {
    const store = reactive<Record<string, any>>({ __new__: { data: { _metadata: { persisted: false, adding: {} } } } })
    const $cwa = fakeCwa(store)
    const media = computed(() => heldMedia($cwa, '__new__', 'file'))
    expect(media.value).toBeUndefined()

    holdUpload($cwa, '__new__', 'file', new File(['x'.repeat(2048)], 'cat.png', { type: 'image/png' }))
    expect(media.value).toEqual({ contentUrl: 'blob:held-1', fileSize: 2048, mimeType: 'image/png', formattedFileSize: '2 KB' })

    releaseUpload($cwa, '__new__', 'file')
    expect(media.value).toBeUndefined()
  })

  test('discarding the component being added revokes its held preview', async () => {
    const store = reactive<Record<string, any>>({ __new__: { data: { _metadata: { persisted: false, adding: {} } } } })
    const $cwa = fakeCwa(store)
    holdUpload($cwa, '__new__', 'file', new File(['x'], 'cat.png', { type: 'image/png' }))

    delete store.__new__
    await nextTick()

    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:held-1')
    expect(heldMedia($cwa, '__new__', 'file')).toBeUndefined()
  })

  test('a held preview moved to the created component on Add is not revoked when the adding ends', async () => {
    const store = reactive<Record<string, any>>({
      '__new__': { data: { _metadata: { persisted: false, adding: {} } } },
      '/component/images/1': { data: { _metadata: {} } },
    })
    const $cwa = fakeCwa(store)
    holdUpload($cwa, '__new__', 'file', new File(['x'], 'cat.png', { type: 'image/png' }))

    moveHeldUploads($cwa, '__new__', '/component/images/1', ['file'])
    delete store.__new__
    await nextTick()

    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    expect(heldMedia($cwa, '/component/images/1', 'file')?.contentUrl).toBe('blob:held-1')
  })

  test('a replaced preview is revoked once, and the replacement only when the adding ends', async () => {
    const store = reactive<Record<string, any>>({ __new__: { data: { _metadata: { persisted: false, adding: {} } } } })
    const $cwa = fakeCwa(store)
    holdUpload($cwa, '__new__', 'file', new File(['x'], 'cat.png', { type: 'image/png' }))
    holdUpload($cwa, '__new__', 'file', new File(['y'], 'dog.png', { type: 'image/png' }))
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:held-1')

    delete store.__new__
    await nextTick()

    expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:held-1'], ['blob:held-2']])
  })

  test('a preview whose adding ends during an Add is kept for the Add to move, and revoked once the Add ends without moving it', async () => {
    const store = reactive<Record<string, any>>({ __new__: { data: { _metadata: { persisted: false, adding: {} } } } })
    const $cwa = fakeCwa(store)
    holdUpload($cwa, '__new__', 'file', new File(['x'], 'cat.png', { type: 'image/png' }))

    await whileAdding($cwa, async () => {
      delete store.__new__
      await nextTick()
      expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    })
    await nextTick()

    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:held-1')
  })
})
