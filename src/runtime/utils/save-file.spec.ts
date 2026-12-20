import { afterEach, expect, test, vi } from 'vitest'
import { saveFile } from './save-file'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('saving makes a blob of the type given, clicks a download link named after the file, and revokes the address afterwards', async () => {
  vi.useFakeTimers()
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:export')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL, revokeObjectURL }))
  const clicked: [string, string | null, boolean][] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push([this.download, this.getAttribute('href'), this.isConnected])
  })

  saveFile({ name: 'personal-data-1.json', content: '{}\n', type: 'application/json;charset=utf-8' })

  const blob = createObjectURL.mock.calls[0]![0]
  expect(blob.type).toBe('application/json;charset=utf-8')
  expect(await blob.text()).toBe('{}\n')
  expect(clicked).toEqual([['personal-data-1.json', 'blob:export', true]])
  expect(document.querySelector('a[download]')).toBeNull()
  expect(revokeObjectURL).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:export')
})
