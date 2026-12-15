import { describe, expect, test } from 'vitest'
import { jsonPost, proofBody } from './json-post'

describe('a proof body', () => {
  test('carries the password and every factor given', () => {
    expect(proofBody({ password: 'secret', twoFactorCode: '123456' })).toEqual({ password: 'secret', twoFactorCode: '123456' })
    expect(proofBody({ password: 'secret', code: { type: 'recovery', value: 'abcd' } })).toEqual({ password: 'secret', code: { type: 'recovery', value: 'abcd' } })
  })

  test('leaves out an empty password, so an SSO-only user sends none', () => {
    expect(proofBody({ password: '', twoFactorCode: '123456' })).toEqual({ twoFactorCode: '123456' })
  })

  test('leaves out a factor that was not given', () => {
    expect(proofBody({ password: 'secret', twoFactorCode: undefined })).toEqual({ password: 'secret' })
    expect(Object.keys(proofBody({ password: undefined, twoFactorCode: undefined }))).toEqual([])
  })
})

describe('a JSON POST', () => {
  test('says it is JSON, is never retried and keeps the caller\'s timeout', () => {
    expect(jsonPost({ password: 'secret' }, 15000)).toEqual({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { password: 'secret' }, retry: 0, timeout: 15000 })
  })

  test('sends an empty object when there is no body, so a cross-site POST is still JSON', () => {
    expect(jsonPost(undefined, 60000).body).toEqual({})
  })
})
