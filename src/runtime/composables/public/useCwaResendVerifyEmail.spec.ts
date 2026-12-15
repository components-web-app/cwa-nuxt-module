// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi, beforeEach } from 'vitest'
import { createFetchError } from 'ofetch'
import { consola as logger } from 'consola'
import * as cwaComposable from '#cwa/composables/public/cwa'
import { useCwaResendVerifyEmail } from '#cwa/composables/public/useCwaResendVerifyEmail'

function makeFetchError(status: number, message?: string, statusMessage?: string) {
  return createFetchError({
    options: { method: 'POST' },
    response: {
      status,
      statusText: statusMessage ?? '',
      _data: message ? { message } : {},
    },
  })
}

describe('useCwaResendVerifyEmail', () => {
  const mockAuth = {
    resendVerifyEmail: vi.fn(),
    resendVerifyNewEmail: vi.fn(),
  }
  const mockCwa = { auth: mockAuth }

  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(mockCwa)
    mockAuth.resendVerifyEmail.mockReset()
    mockAuth.resendVerifyNewEmail.mockReset()
  })

  test('initial state', () => {
    const { error, submitting, success } = useCwaResendVerifyEmail()
    expect(error.value).toBeUndefined()
    expect(submitting.value).toBe(false)
    expect(success.value).toBe(false)
  })

  test('resendVerifyEmail with empty username sets error without calling API', async () => {
    const { resendVerifyEmail, error } = useCwaResendVerifyEmail()
    await resendVerifyEmail('', 'current')
    expect(error.value).toBe('Please enter a username')
    expect(mockAuth.resendVerifyEmail).not.toHaveBeenCalled()
  })

  test('calls auth.resendVerifyEmail when type is "current"', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue({})
    const { resendVerifyEmail } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'current')
    expect(mockAuth.resendVerifyEmail).toHaveBeenCalledWith('user@example.com')
    expect(mockAuth.resendVerifyNewEmail).not.toHaveBeenCalled()
  })

  test('calls auth.resendVerifyNewEmail when type is "new"', async () => {
    mockAuth.resendVerifyNewEmail.mockResolvedValue({})
    const { resendVerifyEmail } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'new')
    expect(mockAuth.resendVerifyNewEmail).toHaveBeenCalledWith('user@example.com')
    expect(mockAuth.resendVerifyEmail).not.toHaveBeenCalled()
  })

  test('defaults to the current address endpoint when no type is passed', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue({})
    const { resendVerifyEmail } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com')
    expect(mockAuth.resendVerifyEmail).toHaveBeenCalledWith('user@example.com')
    expect(mockAuth.resendVerifyNewEmail).not.toHaveBeenCalled()
  })

  test('defaults to the current address endpoint when type is explicitly undefined', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue({})
    const { resendVerifyEmail } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', undefined)
    expect(mockAuth.resendVerifyEmail).toHaveBeenCalledWith('user@example.com')
    expect(mockAuth.resendVerifyNewEmail).not.toHaveBeenCalled()
  })

  test('only an explicit "new" type reaches the pending email change endpoint', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue({})
    const { resendVerifyEmail } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'bogus' as unknown as 'current' | 'new')
    expect(mockAuth.resendVerifyNewEmail).not.toHaveBeenCalled()
    expect(mockAuth.resendVerifyEmail).toHaveBeenCalledWith('user@example.com')
  })

  test('success is true on successful response', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue({})
    const { resendVerifyEmail, success } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'current')
    expect(success.value).toBe(true)
  })

  test('FetchError 404 sets username not found message', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue(makeFetchError(404))
    const { resendVerifyEmail, error } = useCwaResendVerifyEmail()
    await resendVerifyEmail('ghost@example.com', 'current')
    expect(error.value).toBe('Username not found')
  })

  test('FetchError uses data.message when available', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue(makeFetchError(500, 'Custom error message'))
    const { resendVerifyEmail, error } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'current')
    expect(error.value).toBe('Custom error message')
  })

  test('FetchError falls back to statusMessage', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue(makeFetchError(502, undefined, 'Bad Gateway'))
    const { resendVerifyEmail, error } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'current')
    expect(error.value).toBe('Bad Gateway')
  })

  test('FetchError falls back to generic message', async () => {
    mockAuth.resendVerifyEmail.mockResolvedValue(createFetchError({ options: {}, response: { _data: {} } }))
    const { resendVerifyEmail, error } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'current')
    expect(error.value).toBe('Unexpected error')
  })

  test('submitting is true during API call and false after', async () => {
    let capturedSubmitting: boolean | undefined
    mockAuth.resendVerifyEmail.mockImplementation(async () => {
      capturedSubmitting = true
      return {}
    })
    const { resendVerifyEmail, submitting } = useCwaResendVerifyEmail()
    await resendVerifyEmail('user@example.com', 'current')
    expect(capturedSubmitting).toBe(true)
    expect(submitting.value).toBe(false)
  })

  describe('a throttled request (#353)', () => {
    function throttled(headers: Record<string, string> = {}) {
      return createFetchError({
        options: {},
        response: Object.assign(new Response(null, { status: 429, headers }), { _data: {} }),
      } as any)
    }

    test.each(['current', 'new'] as const)('for the %s address, says when another can be sent and counts down to it', async (type) => {
      vi.useFakeTimers()
      mockAuth.resendVerifyEmail.mockResolvedValue(throttled({ 'Retry-After': '240' }))
      mockAuth.resendVerifyNewEmail.mockResolvedValue(throttled({ 'Retry-After': '240' }))
      const { resendVerifyEmail, error, success, retryIn } = useCwaResendVerifyEmail()

      await resendVerifyEmail('user@example.com', type)

      expect(error.value).toBe('A confirmation email was already sent. You can send another in 4 minutes.')
      expect(success.value).toBe(false)
      expect(retryIn.value).toBe(240)
      vi.advanceTimersByTime(1000)
      expect(retryIn.value).toBe(239)
      vi.advanceTimersByTime(239_000)
      expect(retryIn.value).toBe(0)
    })

    test.each(['current', 'new'] as const)('for the %s address, a failed send says so and allows an immediate retry', async (type) => {
      mockAuth.resendVerifyEmail.mockResolvedValue(makeFetchError(503, 'Symfony mailer transport error'))
      mockAuth.resendVerifyNewEmail.mockResolvedValue(makeFetchError(503, 'Symfony mailer transport error'))
      const { resendVerifyEmail, error, success, retryIn } = useCwaResendVerifyEmail()

      await resendVerifyEmail('user@example.com', type)

      expect(error.value).toBe('The email couldn\'t be sent. Please try again.')
      expect(success.value).toBe(false)
      expect(retryIn.value).toBe(0)
    })

    test('without a usable Retry-After it says shortly, with no countdown', async () => {
      mockAuth.resendVerifyEmail.mockResolvedValue(throttled())
      const { resendVerifyEmail, error, retryIn } = useCwaResendVerifyEmail()

      await resendVerifyEmail('user@example.com', 'current')

      expect(error.value).toBe('A confirmation email was already sent. You can send another shortly.')
      expect(retryIn.value).toBe(0)
    })
  })

  describe('a new request after a successful one (#355)', () => {
    test.each([
      ['current', 429],
      ['current', 503],
      ['new', 429],
      ['new', 503],
    ] as const)('for the %s address, a following %i leaves success false', async (type, status) => {
      const endpoint = type === 'new' ? mockAuth.resendVerifyNewEmail : mockAuth.resendVerifyEmail
      endpoint.mockResolvedValueOnce({})
      endpoint.mockResolvedValueOnce(makeFetchError(status))
      const { resendVerifyEmail, error, success } = useCwaResendVerifyEmail()

      await resendVerifyEmail('user@example.com', type)
      expect(success.value).toBe(true)

      await resendVerifyEmail('user@example.com', type)
      expect(error.value).toBeDefined()
      expect(success.value).toBe(false)
    })
  })

  describe('the API refusing to send the email (#356)', () => {
    test.each(['current', 'new'] as const)('for the %s address, a 400 with no body asks the visitor to contact the administrator and warns once', async (type) => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      mockAuth.resendVerifyEmail.mockResolvedValue(makeFetchError(400, undefined, 'Bad Request'))
      mockAuth.resendVerifyNewEmail.mockResolvedValue(makeFetchError(400, undefined, 'Bad Request'))
      const { resendVerifyEmail, error, success } = useCwaResendVerifyEmail()

      await resendVerifyEmail('user@example.com', type)

      expect(error.value).toBe('The email couldn\'t be sent. Please contact the site administrator.')
      expect(success.value).toBe(false)
      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0]!.join(' ')).toContain('user.email_links.allowed_origins')
      expect(warn.mock.calls[0]!.join(' ')).toContain('default_origin')
      warn.mockRestore()
    })
  })
})
