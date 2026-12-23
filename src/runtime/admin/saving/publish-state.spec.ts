import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { reactive, ref } from 'vue'
import { usePublishState } from './publish-state'

const confirm = vi.hoisted(() => vi.fn())
const live = vi.hoisted(() => ({ peers: [] as Record<string, unknown>[], askedAbout: [] as string[] }))

vi.mock('#cwa/composables/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
const nuxt = vi.hoisted(() => ({ app: { runWithContext: (run: () => unknown) => run() } as { runWithContext: (run: () => unknown) => unknown } | undefined }))
vi.mock('#app/nuxt', () => ({ tryUseNuxtApp: () => nuxt.app }))
vi.mock('#cwa/resources/realtime-view', () => ({
  realtimeView: () => ({
    load: async () => ({
      inOtherVersion: (iri: string) => {
        live.askedAbout.push(iri)
        return live.peers
      },
    }),
  }),
}))

const SAM = { user: { id: '/users/sam', name: 'Sam' }, isSelf: false }
const ME = { user: { id: '/users/me', name: 'Me' }, isSelf: true }

const settled = () => new Promise(resolve => setTimeout(resolve, 0))

function answer() {
  let resolve: (went: boolean) => void = () => {}
  confirm.mockImplementationOnce(() => new Promise<boolean>((done) => {
    resolve = done
  }))
  return (went: boolean) => resolve(went)
}

const NOW = new Date('2026-09-25T12:00:00Z')

function setup(data: Record<string, any>) {
  const state = reactive<Record<string, any>>({})
  const resource = ref(data)
  let finish: (saved?: unknown) => void = () => {}
  const updateResource = vi.fn(() => new Promise<unknown>((resolve) => {
    finish = resolve
  }))
  const $cwa = {
    admin: {
      resourceStackManager: {
        getState: (key: string) => state[key],
        setState: (key: string, value: any) => {
          state[key] = value
        },
      },
    },
    resources: { getResource: () => ({ value: { data: resource.value } }) },
    resourcesManager: { updateResource },
  }
  const publish = usePublishState($cwa as any, ref('/component/c1'))
  return { publish, updateResource, resource, finish: (saved?: unknown) => finish(saved) }
}

const draft = (publishedAt?: string) => ({ '@id': '/component/c1', publishedAt, '_metadata': { publishable: { published: false } } })

describe('usePublishState (#459)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    confirm.mockReset()
    live.peers = []
    live.askedAbout = []
    nuxt.app = { runWithContext: (run: () => unknown) => run() }
  })

  test('a draft not being scheduled publishes now, sending "now" for the API\'s clock (#381), and is saving until the request ends', async () => {
    const { publish, updateResource, finish } = setup(draft())

    expect(publish.action.value).toBe('Publish now')
    const running = publish.run()
    await settled()
    expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/c1', data: { publishedAt: 'now' }, retry: expect.any(Function), onHeld: expect.any(Function) })
    expect(publish.saving.value).toBe(true)
    finish()
    await running
    expect(publish.saving.value).toBe(false)
  })

  test('scheduling sends the chosen time, and nothing until one is chosen', async () => {
    const { publish, updateResource } = setup(draft())

    publish.scheduling.value = true
    expect(publish.action.value).toBe('Schedule')
    await publish.run()
    expect(updateResource).not.toHaveBeenCalled()

    publish.scheduleValue.value = '2026-10-01T08:00:00.000Z'
    publish.run()
    await settled()
    expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/c1', data: { publishedAt: '2026-10-01T08:00:00.000Z' }, retry: expect.any(Function), onHeld: expect.any(Function) })
  })

  test('a chosen time already past when saved publishes now (#381)', async () => {
    const { publish, updateResource } = setup(draft())

    publish.scheduling.value = true
    publish.scheduleValue.value = '2026-09-25T11:00:00.000Z'
    publish.run()
    await settled()
    expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/c1', data: { publishedAt: 'now' }, retry: expect.any(Function), onHeld: expect.any(Function) })
  })

  test('a scheduled draft starts with scheduling on and its date chosen, and Cancel schedule clears it', () => {
    const { publish, updateResource } = setup(draft('2026-10-01T08:00:00+00:00'))

    expect(publish.scheduledAt.value).toBe('2026-10-01T08:00:00+00:00')
    expect(publish.scheduling.value).toBe(true)
    expect(publish.scheduleValue.value).toBe('2026-10-01T08:00:00+00:00')
    publish.cancelSchedule()
    expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/c1', data: { publishedAt: null }, retry: expect.any(Function), onHeld: expect.any(Function) })
  })

  test('a publish the API refuses is marked failed, and Retry sends it again, clearing the failure once it is saved', async () => {
    const { publish, updateResource, finish } = setup(draft())

    const first = publish.run()
    await settled()
    finish()
    await first
    expect(publish.failed.value).toBe(true)

    const again = publish.retry()
    expect(updateResource).toHaveBeenLastCalledWith({ endpoint: '/component/c1', data: { publishedAt: 'now' }, retry: expect.any(Function), onHeld: expect.any(Function) })
    finish({ '@id': '/component/c1' })
    await again
    expect(updateResource).toHaveBeenCalledTimes(2)
    expect(publish.failed.value).toBe(false)
  })

  test('the publish hands the bar a retry, so Retry on a field the API refused it for publishes again (#461)', async () => {
    const { publish, updateResource, finish } = setup(draft())

    const first = publish.run()
    await settled()
    finish()
    await first
    const { retry } = (updateResource.mock.calls[0] as unknown as [{ retry: () => Promise<void> }])[0]
    const again = retry()

    expect(updateResource).toHaveBeenCalledTimes(2)
    expect(updateResource).toHaveBeenLastCalledWith(expect.objectContaining({ data: { publishedAt: 'now' } }))
    finish({ '@id': '/component/c1' })
    await again
    expect(publish.failed.value).toBe(false)
  })

  test('a failed schedule retried after its time has passed publishes now (#381)', async () => {
    const { publish, updateResource, finish } = setup(draft())
    publish.scheduling.value = true
    publish.scheduleValue.value = '2026-09-25T12:05:00.000Z'

    const first = publish.run()
    await settled()
    finish()
    await first
    vi.setSystemTime(new Date('2026-09-25T12:10:00Z'))
    publish.retry()

    expect(updateResource).toHaveBeenLastCalledWith({ endpoint: '/component/c1', data: { publishedAt: 'now' }, retry: expect.any(Function), onHeld: expect.any(Function) })
  })

  test('a second press while publishing sends nothing more', async () => {
    const { publish, updateResource } = setup(draft())

    publish.run()
    publish.run()
    publish.cancelSchedule()
    await settled()

    expect(updateResource).toHaveBeenCalledTimes(1)
  })

  test('a live resource has no publish action', () => {
    const { publish } = setup({ '@id': '/component/c1', 'publishedAt': '2026-01-01T00:00:00Z', '_metadata': { publishable: { published: true } } })

    expect(publish.action.value).toBeUndefined()
    expect(publish.scheduledAt.value).toBeUndefined()
  })

  describe('publishing over someone in the live version', () => {
    test('asks nothing and publishes with nobody else in the live version', async () => {
      const { publish, updateResource } = setup(draft())

      publish.run()
      await settled()

      expect(live.askedAbout).toStrictEqual(['/component/c1'])
      expect(confirm).not.toHaveBeenCalled()
      expect(updateResource).toHaveBeenCalledTimes(1)
    })

    test('asks nothing when only your other window has the live version', async () => {
      live.peers = [{ ...ME, state: 'editing' }]
      const { publish, updateResource } = setup(draft())

      publish.run()
      await settled()

      expect(confirm).not.toHaveBeenCalled()
      expect(updateResource).toHaveBeenCalledTimes(1)
    })

    test('asks before publishing over someone editing the live version, Cancel first, Publish not a danger', async () => {
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish } = setup(draft())
      const went = answer()

      publish.run()
      await settled()

      expect(confirm).toHaveBeenCalledWith({ title: 'Publish over Sam\'s changes?', description: 'Sam is editing the live version.', keep: 'Cancel', go: 'Publish', tone: 'accent' })
      went(false)
    })

    test('with no Nuxt app at setup it still asks, and throws nothing', async () => {
      nuxt.app = undefined
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish, updateResource, finish } = setup(draft())
      confirm.mockResolvedValueOnce(true)

      const running = publish.run()
      await settled()
      finish({ '@id': '/component/c1' })

      await expect(running).resolves.toStrictEqual({ '@id': '/component/c1' })
      expect(confirm).toHaveBeenCalledOnce()
      expect(updateResource).toHaveBeenCalledOnce()
    })

    test('Cancel publishes nothing and leaves the draft as it was', async () => {
      live.peers = [{ ...SAM, state: 'selected' }]
      const { publish, updateResource } = setup(draft())
      confirm.mockResolvedValueOnce(false)

      const saved = await publish.run()

      expect(saved).toBeUndefined()
      expect(updateResource).not.toHaveBeenCalled()
      expect(publish.saving.value).toBe(false)
      expect(publish.failed.value).toBe(false)
    })

    test('Publish publishes once, as without the question', async () => {
      live.peers = [{ ...SAM, state: 'selected' }]
      const { publish, updateResource, finish } = setup(draft())
      confirm.mockResolvedValueOnce(true)

      const running = publish.run()
      await settled()
      finish({ '@id': '/component/c1' })
      await running

      expect(updateResource).toHaveBeenCalledTimes(1)
      expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/c1', data: { publishedAt: 'now' }, retry: expect.any(Function), onHeld: expect.any(Function) })
    })

    test('nothing is sent, flushed or held while the question is open, and the button does not read as publishing', async () => {
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish, updateResource } = setup(draft())
      const went = answer()

      publish.run()
      await settled()
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(updateResource).not.toHaveBeenCalled()
      expect(publish.saving.value).toBe(false)

      went(true)
      await settled()
      expect(updateResource).toHaveBeenCalledTimes(1)
    })

    test('a second press while the question is open asks nothing more and sends nothing more', async () => {
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish, updateResource } = setup(draft())
      const went = answer()

      publish.run()
      await settled()
      publish.run()
      publish.cancelSchedule()
      await settled()
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(updateResource).not.toHaveBeenCalled()

      went(true)
      await settled()
      expect(updateResource).toHaveBeenCalledTimes(1)
    })

    test('Retry while the question is open sends nothing', async () => {
      const { publish, updateResource, finish } = setup(draft())
      const first = publish.run()
      await settled()
      finish()
      await first
      live.peers = [{ ...SAM, state: 'editing' }]
      const went = answer()

      publish.run()
      await settled()
      publish.retry()

      expect(updateResource).toHaveBeenCalledTimes(1)
      went(false)
    })

    test('Schedule asks too, its button reading Schedule, then sends the chosen time', async () => {
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish, updateResource } = setup(draft())
      publish.scheduling.value = true
      publish.scheduleValue.value = '2026-10-01T08:00:00.000Z'
      confirm.mockResolvedValueOnce(true)

      publish.run()
      await settled()

      expect(confirm).toHaveBeenCalledTimes(1)
      expect(confirm).toHaveBeenCalledWith({ title: 'Publish over Sam\'s changes?', description: 'Sam is editing the live version.', keep: 'Cancel', go: 'Schedule', tone: 'accent' })
      expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { publishedAt: '2026-10-01T08:00:00.000Z' } }))
    })

    test('a scheduled time that passes while the question is open publishes now (#381)', async () => {
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish, updateResource } = setup(draft())
      publish.scheduling.value = true
      publish.scheduleValue.value = '2026-09-25T12:05:00.000Z'
      const went = answer()

      publish.run()
      await settled()
      vi.setSystemTime(new Date('2026-09-25T12:10:00Z'))
      went(true)
      await settled()

      expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { publishedAt: 'now' } }))
    })

    test('Cancel schedule never asks', async () => {
      live.peers = [{ ...SAM, state: 'editing' }]
      const { publish, updateResource } = setup(draft('2026-10-01T08:00:00+00:00'))

      publish.cancelSchedule()

      expect(confirm).not.toHaveBeenCalled()
      expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { publishedAt: null } }))
    })
  })
})
