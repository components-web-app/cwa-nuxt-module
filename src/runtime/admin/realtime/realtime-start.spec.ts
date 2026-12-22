import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { WatchHandle } from 'vue'
import { watchRealtime } from './realtime-start'
import { RealtimeSession } from '#cwa/admin/realtime/realtime-session'

vi.mock('#cwa/admin/realtime/realtime-session', () => ({
  RealtimeSession: vi.fn(function () {
    return { start: vi.fn(), stop: vi.fn() }
  }),
}))

const handles: WatchHandle[] = []

function setup({ hub = 'https://api.test/.well-known/mercure', canEdit = true, realtime, connected }: { hub?: string | null, canEdit?: boolean, realtime?: { enabled?: boolean }, connected?: boolean } = {}) {
  const editor = ref(canEdit)
  const mercureStore = reactive({ hub, connected })
  const $cwa = { realtimeConfig: realtime, auth: { canEdit: computed(() => editor.value) } }
  const nuxtApp = { name: 'APP' }
  const resourcesStore = { name: 'RESOURCES' }
  const setSink = vi.fn()
  handles.push(watchRealtime({ $cwa: $cwa as never, nuxtApp: nuxtApp as never, resourcesStore: resourcesStore as never, mercureStore: mercureStore as never, setSink }))
  return { editor, mercureStore, $cwa, nuxtApp, resourcesStore, setSink }
}

function session(index = 0) {
  return vi.mocked(RealtimeSession).mock.results[index]!.value
}

afterEach(() => {
  handles.splice(0).forEach(stop => stop())
  vi.clearAllMocks()
})

describe('watchRealtime', () => {
  test('an editor with a Mercure hub gets a real-time session, started as connected and registered as Mercure\'s message sink', async () => {
    const { $cwa, nuxtApp, resourcesStore, mercureStore, setSink } = setup()
    await flushPromises()

    expect(RealtimeSession).toHaveBeenCalledExactlyOnceWith($cwa, resourcesStore, nuxtApp, mercureStore)
    expect(session().start).toHaveBeenCalledExactlyOnceWith(true)
    expect(setSink).toHaveBeenLastCalledWith(session())
  })

  test('a session started after the connection was lost starts paused', async () => {
    setup({ connected: false })
    await flushPromises()

    expect(session().start).toHaveBeenCalledExactlyOnceWith(false)
  })

  test.each([
    { name: 'a visitor', options: { canEdit: false } },
    { name: 'an editor with real-time turned off', options: { realtime: { enabled: false } } },
    { name: 'an editor when Mercure has no hub', options: { hub: null } },
  ])('$name gets no session and no sink', async ({ options }) => {
    const { setSink } = setup(options)
    await flushPromises()

    expect(RealtimeSession).not.toHaveBeenCalled()
    expect(setSink).not.toHaveBeenCalledWith(expect.anything())
  })

  test('a hub that arrives later starts the session', async () => {
    const { mercureStore, setSink } = setup({ hub: null })
    await flushPromises()

    mercureStore.hub = 'https://api.test/.well-known/mercure'
    await flushPromises()

    expect(setSink).toHaveBeenLastCalledWith(session())
  })

  test('losing the right to edit removes the sink and stops the session; regaining it starts the same session again', async () => {
    const { editor, setSink } = setup()
    await flushPromises()

    editor.value = false
    await flushPromises()
    expect(setSink).toHaveBeenLastCalledWith(undefined)
    expect(session().stop).toHaveBeenCalledOnce()

    editor.value = true
    await flushPromises()
    expect(RealtimeSession).toHaveBeenCalledOnce()
    expect(session().start).toHaveBeenCalledTimes(2)
    expect(setSink).toHaveBeenLastCalledWith(session())
  })

  test('losing the right to edit while the session code loads leaves it off', async () => {
    const { editor, setSink } = setup()
    editor.value = false
    await flushPromises()

    expect(RealtimeSession).not.toHaveBeenCalled()
    expect(setSink).not.toHaveBeenCalledWith(expect.anything())
  })
})
