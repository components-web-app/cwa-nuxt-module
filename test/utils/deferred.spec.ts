import { describe, expect, test } from 'vitest'
import { deferred } from './deferred'

describe('deferred', () => {
  test('resolves its promise with the value given', async () => {
    const pending = deferred<number>()
    pending.resolve(3)

    await expect(pending.promise).resolves.toBe(3)
  })

  test('rejects its promise with the reason given', async () => {
    const pending = deferred()
    pending.reject(new Error('refused'))

    await expect(pending.promise).rejects.toThrow('refused')
  })
})
