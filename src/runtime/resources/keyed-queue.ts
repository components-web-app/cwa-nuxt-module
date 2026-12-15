// Runs async tasks one after another per key, and tells whether a key still has tasks waiting.
import { shallowReactive } from 'vue'

export interface KeyedQueue<K> {
  run<T>(key: K, task: (waited: boolean) => Promise<T>): Promise<T>
  has(key: K): boolean
  settled(key: K): Promise<void>
}

export function keyedQueue<K>(): KeyedQueue<K> {
  const tails = shallowReactive(new Map<K, Promise<void>>())
  return {
    run(key, task) {
      const previous = tails.get(key)
      const next = (previous ?? Promise.resolve()).then(() => task(!!previous))
      const settled = next.then(() => undefined, () => undefined)
      tails.set(key, settled)
      void settled.then(() => {
        if (tails.get(key) === settled) {
          tails.delete(key)
        }
      })
      return next
    },
    has: key => tails.has(key),
    settled: key => tails.get(key) ?? Promise.resolve(),
  }
}
