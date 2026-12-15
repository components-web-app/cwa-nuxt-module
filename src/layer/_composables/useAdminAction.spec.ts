// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { useAdminAction } from './useAdminAction'

const confirm = vi.hoisted(() => vi.fn())

vi.mock('#cwa/composables/public/cwa-confirm', () => ({
  useCwaConfirm: () => confirm,
}))

function setup() {
  let action!: ReturnType<typeof useAdminAction>
  mount(defineComponent({
    setup() {
      action = useAdminAction()
      return () => null
    },
  }))
  return action
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const purge = { title: 'Purge the page cache?', go: 'Purge page cache' }

describe('useAdminAction', () => {
  afterEach(() => {
    confirm.mockReset()
  })

  test('with no confirm the work runs at once, busy while it runs, and its answer is returned', async () => {
    const action = setup()
    const work = deferred<string>()
    const running = action.run(() => work.promise)

    expect(confirm).not.toHaveBeenCalled()
    expect(action.busy.value).toBe(true)
    expect(action.asking.value).toBe(false)
    work.resolve('done')
    expect(await running).toBe('done')
    expect(action.busy.value).toBe(false)
  })

  test('a confirm is asked first, and the work is busy only once it is confirmed', async () => {
    const action = setup()
    const answer = deferred<boolean>()
    confirm.mockReturnValueOnce(answer.promise)
    const work = vi.fn(async () => {
      expect(action.busy.value).toBe(true)
      expect(action.asking.value).toBe(false)
      return 'done'
    })

    const running = action.run(work, purge)
    expect(confirm).toHaveBeenCalledWith(purge)
    expect(action.asking.value).toBe(true)
    expect(action.busy.value).toBe(false)
    expect(work).not.toHaveBeenCalled()

    answer.resolve(true)
    expect(await running).toBe('done')
    expect(work).toHaveBeenCalledOnce()
    expect(action.asking.value).toBe(false)
    expect(action.busy.value).toBe(false)
  })

  test('a cancelled confirm runs nothing, answers undefined and frees the action', async () => {
    const action = setup()
    confirm.mockResolvedValueOnce(false)
    const work = vi.fn(async () => 'done')

    expect(await action.run(work, purge)).toBeUndefined()
    expect(work).not.toHaveBeenCalled()
    expect(action.asking.value).toBe(false)

    confirm.mockResolvedValueOnce(true)
    expect(await action.run(work, purge)).toBe('done')
  })

  test('a second run while one is asking or working is ignored, without asking again', async () => {
    const action = setup()
    const answer = deferred<boolean>()
    confirm.mockReturnValueOnce(answer.promise)
    const work = deferred<string>()
    const first = action.run(() => work.promise, purge)

    const second = vi.fn(async () => 'second')
    expect(await action.run(second, purge)).toBeUndefined()
    answer.resolve(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(action.busy.value).toBe(true)
    expect(await action.run(second)).toBeUndefined()

    work.resolve('first')
    expect(await first).toBe('first')
    expect(second).not.toHaveBeenCalled()
    expect(confirm).toHaveBeenCalledOnce()
  })

  test('work that throws passes the error on and frees the action', async () => {
    const action = setup()
    await expect(action.run(async () => {
      throw new Error('offline')
    })).rejects.toThrow('offline')
    expect(action.busy.value).toBe(false)
    expect(await action.run(async () => 'again')).toBe('again')
  })
})
