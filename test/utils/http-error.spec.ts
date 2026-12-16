import { describe, expect, test } from 'vitest'
import { FetchError } from 'ofetch'
import { httpError } from './http-error'

describe('httpError', () => {
  test('is an ofetch FetchError carrying the status, body and headers of the answer', () => {
    const error = httpError(429, { reason: 'too_many_attempts' }, { headers: { 'Retry-After': '60' }, statusText: 'Too Many Requests' })

    expect(error).toBeInstanceOf(FetchError)
    expect(error.statusCode).toBe(429)
    expect(error.status).toBe(429)
    expect(error.data).toEqual({ reason: 'too_many_attempts' })
    expect(error.statusMessage).toBe('Too Many Requests')
    expect(error.response?.status).toBe(429)
    expect(error.response?.headers.get('retry-after')).toBe('60')
  })

  test('names the request it failed', () => {
    const error = httpError(401, undefined, { request: 'https://api.example.com/login', method: 'POST' })

    expect(error.request).toBe('https://api.example.com/login')
    expect(error.options?.method).toBe('POST')
  })

  test('has no answer when it has no status, as a network failure', () => {
    const error = httpError(undefined, { ignored: true })

    expect(error.statusCode).toBeUndefined()
    expect(error.data).toBeUndefined()
    expect(error.response).toBeUndefined()
  })
})
