import { describe, expect, test, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { passwordPolicy } from './password-policy'
import { CwaServices } from '#cwa/cwa-services'

const rules = { minLength: 12, maxLength: 4096, notCompromised: true }

function cwaWith(fetch: (...args: any[]) => Promise<unknown>) {
  return { cwaFetch: { fetch: vi.fn(fetch) }, services: new CwaServices() } as any
}

describe('the password policy (#616)', () => {
  test('is read from GET /_/password_policy', async () => {
    const $cwa = cwaWith(async () => ({ ...rules }))

    const policy = passwordPolicy($cwa)
    expect(policy.value).toBeUndefined()
    await flushPromises()

    expect($cwa.cwaFetch.fetch).toHaveBeenCalledWith('/_/password_policy')
    expect(policy.value).toEqual(rules)
  })

  test('is asked for once per app, however many fields show it, and each app asks for its own', async () => {
    const first = cwaWith(async () => ({ ...rules }))
    const second = cwaWith(async () => ({ ...rules, minLength: 16 }))

    const a = passwordPolicy(first)
    const b = passwordPolicy(first)
    await flushPromises()
    const c = passwordPolicy(first)
    const other = passwordPolicy(second)
    await flushPromises()

    expect(first.cwaFetch.fetch).toHaveBeenCalledTimes(1)
    expect(a.value).toEqual(rules)
    expect(b.value).toEqual(rules)
    expect(c.value).toEqual(rules)
    expect(other.value?.minLength).toBe(16)
  })

  test('a failed request leaves no rules, and the next field to show them asks again', async () => {
    let fails = true
    const $cwa = cwaWith(async () => {
      if (fails) {
        throw new Error('offline')
      }
      return { ...rules }
    })

    const policy = passwordPolicy($cwa)
    await flushPromises()
    expect(policy.value).toBeUndefined()

    fails = false
    passwordPolicy($cwa)
    await flushPromises()
    expect($cwa.cwaFetch.fetch).toHaveBeenCalledTimes(2)
    expect(policy.value).toEqual(rules)
  })

  test.each([
    ['nothing', undefined],
    ['the signed-in user', { '@id': '/_/users/me' }],
    ['no minimum', { ...rules, minLength: undefined }],
    ['a minimum that is not a whole number', { ...rules, minLength: '12' }],
    ['a minimum of none', { ...rules, minLength: 0 }],
    ['a maximum below the minimum', { ...rules, maxLength: 8 }],
    ['a breach check that is not a boolean', { ...rules, notCompromised: 'yes' }],
  ])('an answer with %s gives no rules', async (_name, answer) => {
    const policy = passwordPolicy(cwaWith(async () => answer))
    await flushPromises()

    expect(policy.value).toBeUndefined()
  })

  test('keeps only the three rules from the answer', async () => {
    const policy = passwordPolicy(cwaWith(async () => ({ ...rules, extra: 'x' })))
    await flushPromises()

    expect(policy.value).toEqual(rules)
  })
})
