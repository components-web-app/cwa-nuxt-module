import { vi } from 'vitest'

export function fakeWriteHeaders() {
  const writeHeaders: Record<string, string> = {}
  const setWriteHeader = vi.fn((name: string, value: string) => {
    writeHeaders[name] = value
    return () => {
      if (writeHeaders[name] === value) {
        delete writeHeaders[name]
      }
    }
  })
  return { writeHeaders, setWriteHeader }
}
