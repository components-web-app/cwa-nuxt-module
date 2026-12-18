import { afterEach, describe, expect, test, vi } from 'vitest'
import { createAnnouncer } from './announce'

describe('the announcer', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('the announcer clears and then sets its message, so the same words are voiced twice', () => {
    vi.useFakeTimers()
    const { message, announce } = createAnnouncer()

    announce('Saved')
    vi.advanceTimersByTime(100)
    expect(message.value).toBe('Saved')
    announce('Saved')
    expect(message.value).toBe('')
    vi.advanceTimersByTime(100)
    expect(message.value).toBe('Saved')
  })
})
