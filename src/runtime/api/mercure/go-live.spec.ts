import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { GoLive } from './go-live'

const SERVER_NOW = Date.UTC(2026, 11, 16, 12, 0, 0)

function headers(values: Record<string, string | number>) {
  return { get: (name: string) => (name in values ? String(values[name]) : null) }
}

function http(time: number) {
  return new Date(time).toUTCString()
}

function create(onScreen: (iri: string) => boolean = () => true, spread = 0) {
  const revalidate = vi.fn()
  const goLive = new GoLive({ revalidate, onScreen, spread: () => spread })
  return { goLive, revalidate }
}

describe('GoLive', () => {
  let goLive: GoLive | undefined

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    goLive?.stop()
    goLive = undefined
    vi.useRealTimers()
  })

  test('re-reads a resource once at the go-live its response gave, timed by the server\'s clock from Date and Age, never the browser\'s', () => {
    vi.setSystemTime(SERVER_NOW - 10 * 60_000)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW - 30_000), age: 30, expires: http(SERVER_NOW + 60_000) }))

    vi.advanceTimersByTime(59_999)
    expect(made.revalidate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
    vi.advanceTimersByTime(10 * 60_000)
    expect(made.revalidate).toHaveBeenCalledOnce()
  })

  test('adds the spread to the wait, so visitors on a busy site do not all read at once', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create(() => true, 3000)
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))

    vi.advanceTimersByTime(3999)
    expect(made.revalidate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(made.revalidate).toHaveBeenCalledOnce()
  })

  test.each([
    ['no Date', { expires: http(SERVER_NOW + 1000) }],
    ['an Expires that is not after its Date', { date: http(SERVER_NOW), expires: http(SERVER_NOW) }],
    ['no Expires', { date: http(SERVER_NOW) }],
  ])('schedules nothing for a response with %s', (_, values) => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers(values))

    vi.advanceTimersByTime(60 * 60_000)
    expect(made.revalidate).not.toHaveBeenCalled()
  })

  test('a later response for the resource with no go-live drops its timer', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))
    goLive.observe('/a', headers({ date: http(SERVER_NOW) }))

    vi.advanceTimersByTime(60_000)
    expect(made.revalidate).not.toHaveBeenCalled()
  })

  test('a response read while nothing is waiting leaves the clock offset alone', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/other', headers({ date: http(SERVER_NOW + 60 * 60_000) }))
    goLive.hydrate({ '/a': http(SERVER_NOW + 1000) })

    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))
    vi.advanceTimersByTime(999)
    expect(made.revalidate).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(1)
    expect(made.revalidate).toHaveBeenCalledTimes(2)
  })

  test('a response with no Date leaves a waiting timer as it was', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))
    goLive.observe('/a', headers({ expires: http(SERVER_NOW + 1000) }))

    vi.advanceTimersByTime(999)
    expect(made.revalidate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
  })

  test('a go-live carried from the server render is re-read once in the background to learn the server\'s clock, and is then timed from that answer, never from the browser\'s clock', () => {
    const goLiveAt = SERVER_NOW + 60_000
    vi.setSystemTime(SERVER_NOW + 70_000)
    const made = create(iri => iri !== '/elsewhere')
    goLive = made.goLive
    goLive.hydrate({ '/a': http(goLiveAt), '/elsewhere': http(goLiveAt) })

    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
    vi.advanceTimersByTime(60 * 60_000)
    expect(made.revalidate).toHaveBeenCalledOnce()

    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(goLiveAt) }))
    vi.advanceTimersByTime(59_999)
    expect(made.revalidate).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(1)
    expect(made.revalidate).toHaveBeenLastCalledWith(['/a'])
    expect(made.revalidate).toHaveBeenCalledTimes(2)
  })

  test('an update pushed before the learning re-read answers sets no timer by the browser\'s clock', () => {
    vi.setSystemTime(SERVER_NOW + 70_000)
    const made = create()
    goLive = made.goLive
    goLive.hydrate({ '/a': http(SERVER_NOW + 60_000), '/b': http(SERVER_NOW + 80_000) })
    made.revalidate.mockClear()

    goLive.pushed('/a')
    vi.advanceTimersByTime(60 * 60_000)
    expect(made.revalidate).not.toHaveBeenCalled()
  })

  test('a server render carried after the clock is known is timed at once, with no learning re-read', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/b', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 5_000) }))
    goLive.hydrate({ '/a': http(SERVER_NOW + 1_000) })

    expect(made.revalidate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
  })

  test('a go-live further away than a browser timer can wait is not re-read early and does not spin, and is re-read once when it comes', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const days30 = 30 * 24 * 60 * 60_000
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + days30) }))

    vi.advanceTimersByTime(60_000)
    expect(made.revalidate).not.toHaveBeenCalled()
    expect(timers).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(days30 - 60_000 - 1)
    expect(made.revalidate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
    expect(timers.mock.calls.length).toBeLessThanOrEqual(3)
  })

  test('groups resources going live together into one re-read, and skips one no longer on the page', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create(iri => iri !== '/gone')
    goLive = made.goLive
    for (const iri of ['/a', '/b', '/gone']) {
      goLive.observe(iri, headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))
    }

    vi.advanceTimersByTime(1000)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a', '/b'])
  })

  test('a failed re-read is not retried in a loop, nor again when a later resource goes live', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))
    goLive.observe('/b', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 60_000) }))

    vi.advanceTimersByTime(60 * 60_000)
    expect(made.revalidate.mock.calls).toEqual([[['/a']], [['/b']]])
  })

  test('an update pushed after go-live cancels the timer, and one pushed before it does not', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create(() => true, 3000)
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))

    goLive.pushed('/a')
    vi.advanceTimersByTime(1000)
    goLive.pushed('/a')
    vi.advanceTimersByTime(60_000)
    expect(made.revalidate).not.toHaveBeenCalled()

    goLive.observe('/b', headers({ date: http(SERVER_NOW + 61_000), expires: http(SERVER_NOW + 62_000) }))
    goLive.pushed('/b')
    vi.advanceTimersByTime(4000)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/b'])
  })

  test('on waking or showing the tab after the go-live passed, re-reads at once', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 60_000) }))

    vi.setSystemTime(SERVER_NOW + 60 * 60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(0)
    expect(made.revalidate).toHaveBeenCalledExactlyOnceWith(['/a'])
  })

  test('a resource whose go-live passed stays gone live after its re-read answers with none, and is not read again', () => {
    vi.setSystemTime(SERVER_NOW)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))
    vi.advanceTimersByTime(1000)
    goLive.observe('/a', headers({ date: http(SERVER_NOW + 1000) }))

    expect(goLive.hasGoneLive('/a')).toBe(true)
    vi.advanceTimersByTime(60 * 60_000)
    expect(made.revalidate).toHaveBeenCalledOnce()
  })

  test('says a resource has gone live only once the server\'s clock has passed its go-live', () => {
    vi.setSystemTime(SERVER_NOW - 5 * 60_000)
    const made = create()
    goLive = made.goLive
    goLive.observe('/a', headers({ date: http(SERVER_NOW), expires: http(SERVER_NOW + 1000) }))

    expect(goLive.hasGoneLive('/a')).toBe(false)
    expect(goLive.hasGoneLive('/b')).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(goLive.hasGoneLive('/a')).toBe(true)
  })
})
