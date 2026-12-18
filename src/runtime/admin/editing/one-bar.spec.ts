// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { SHORT_SCREEN_QUERY, useOneBar } from './one-bar'
import { CwaServices } from '#cwa/cwa-services'
import { SHEET_QUERY } from '#cwa/templates/components/core/ui/sheet-media'

function mediaQuery(matches: boolean, phone = false) {
  const listeners = new Set<(event: { matches: boolean }) => void>()
  const list = {
    matches,
    media: SHORT_SCREEN_QUERY,
    addEventListener: vi.fn((_: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener)),
  }
  const matchMedia = vi.fn((query: string) => query === SHORT_SCREEN_QUERY ? list : { matches: query === SHEET_QUERY && phone, media: query, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('matchMedia', matchMedia)
  return {
    list,
    change(next: boolean) {
      list.matches = next
      listeners.forEach(listener => listener({ matches: next }))
    },
  }
}

function host(open = true) {
  return { admin: { resourceStackManager: { showManager: ref(open) } }, services: new CwaServices() }
}

describe('one bar at a time on a short screen (#659)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('the short screen is under 25rem tall, about 400px', () => {
    expect(SHORT_SCREEN_QUERY).toBe('(max-height: 25rem)')
  })

  test('on a short screen with the bar open the header tucks away, and showing the header tucks the bar, for every caller on the same $cwa', () => {
    mediaQuery(true)
    const $cwa = host()
    const header = useOneBar($cwa)
    const manager = useOneBar($cwa)

    expect([header.oneBar.value, header.headerTucked.value, manager.managerTucked.value]).toEqual([true, true, false])

    header.show('header')
    expect([header.headerTucked.value, manager.managerTucked.value]).toEqual([false, true])

    manager.show('manager')
    expect([header.headerTucked.value, manager.managerTucked.value]).toEqual([true, false])
  })

  test('another $cwa keeps its own choice', () => {
    mediaQuery(true)
    const first = host()
    useOneBar(first).show('header')

    expect(useOneBar(host()).managerTucked.value).toBe(false)
    expect(useOneBar(first).managerTucked.value).toBe(true)
  })

  test('nothing tucks at a normal height, or while the bar is closed', () => {
    mediaQuery(false)
    const tall = useOneBar(host())
    tall.show('header')
    expect([tall.oneBar.value, tall.headerTucked.value, tall.managerTucked.value]).toEqual([false, false, false])

    mediaQuery(true)
    const closed = useOneBar(host(false))
    expect([closed.oneBar.value, closed.headerTucked.value, closed.managerTucked.value]).toEqual([false, false, false])
  })

  test('follows the screen turning short and back, and stops listening when its scope ends', () => {
    const media = mediaQuery(false)
    const scope = effectScope()
    const bars = scope.run(() => useOneBar(host()))!

    media.change(true)
    expect(bars.headerTucked.value).toBe(true)
    media.change(false)
    expect(bars.headerTucked.value).toBe(false)

    scope.stop()
    expect(media.list.removeEventListener).toHaveBeenCalledWith('change', media.list.addEventListener.mock.calls[0]![1])
  })

  test('on a phone the header goes while the manager bar is open, with no tab to bring it back, and the bar never tucks', () => {
    mediaQuery(false, true)
    const $cwa = host()
    const bars = useOneBar($cwa)
    bars.show('header')

    expect([bars.oneBar.value, bars.headerTucked.value, bars.managerTucked.value]).toEqual([false, true, false])

    $cwa.admin.resourceStackManager.showManager.value = false
    expect(bars.headerTucked.value).toBe(false)
  })

  test('a phone held sideways is short but not narrow, so it keeps the tabs', () => {
    mediaQuery(true, false)
    const bars = useOneBar(host())
    bars.show('header')

    expect([bars.oneBar.value, bars.headerTucked.value, bars.managerTucked.value]).toEqual([true, false, true])
  })

  test('a phone that is also short still only hides the header', () => {
    mediaQuery(true, true)
    const bars = useOneBar(host())
    bars.show('header')

    expect([bars.oneBar.value, bars.headerTucked.value, bars.managerTucked.value]).toEqual([false, true, false])
  })
})
