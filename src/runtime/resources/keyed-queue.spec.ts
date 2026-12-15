import { describe, expect, test } from 'vitest'
import { computed } from 'vue'
import { keyedQueue } from './keyed-queue'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flush() {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve()
  }
}

describe('keyedQueue', () => {
  test('runs tasks for one key in turn, telling each whether it waited', async () => {
    const queue = keyedQueue<string>()
    const first = deferred()
    const order: string[] = []
    const waited: boolean[] = []

    const a = queue.run('k', (w) => {
      waited.push(w)
      order.push('a start')
      return first.promise.then(() => order.push('a end'))
    })
    const b = queue.run('k', async (w) => {
      waited.push(w)
      order.push('b')
      return 'b result'
    })
    await flush()
    expect(order).toEqual(['a start'])

    first.resolve()
    await a
    expect(await b).toBe('b result')
    expect(order).toEqual(['a start', 'a end', 'b'])
    expect(waited).toEqual([false, true])
  })

  test('runs tasks for different keys at once', async () => {
    const queue = keyedQueue<string>()
    const held = deferred()
    const started: string[] = []
    queue.run('a', () => {
      started.push('a')
      return held.promise
    })
    queue.run('b', async () => {
      started.push('b')
    })
    await flush()
    expect(started).toEqual(['a', 'b'])
    held.resolve()
  })

  test('a failed task rejects its own caller and still lets the next one run', async () => {
    const queue = keyedQueue<string>()
    const failing = queue.run('k', () => Promise.reject(new Error('refused')))
    const next = queue.run('k', async waited => waited)
    await expect(failing).rejects.toThrow('refused')
    expect(await next).toBe(true)
  })

  test('has and settled follow the key until its last task ends, reactively', async () => {
    const queue = keyedQueue<string>()
    const held = deferred()
    const busy = computed(() => queue.has('k'))
    expect(busy.value).toBe(false)
    await expect(queue.settled('k')).resolves.toBeUndefined()

    const running = queue.run('k', () => held.promise)
    expect(busy.value).toBe(true)
    let settled = false
    void queue.settled('k').then(() => {
      settled = true
    })
    await flush()
    expect(settled).toBe(false)

    held.resolve()
    await running
    await flush()
    expect(settled).toBe(true)
    expect(busy.value).toBe(false)
  })
})
