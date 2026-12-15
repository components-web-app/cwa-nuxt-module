// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { assertionCredential, attestationCredential, installWebAuthn, removeWebAuthn } from '../../../../test/utils/webauthn'
import type { FakeWebAuthn } from '../../../../test/utils/webauthn'
import { canUsePasskeys, createPasskey, creationOptions, fromBase64url, getPasskey, NO_PASSKEY_SUPPORT, PasskeyError, requestOptions, toBase64url } from './passkeys'

const text = (buffer: ArrayBuffer) => new TextDecoder().decode(buffer)

describe('base64url (#657)', () => {
  test('round-trips bytes without padding and with the URL alphabet', () => {
    const bytes = new Uint8Array([251, 255, 191, 0, 1])
    const encoded = toBase64url(bytes)
    expect(encoded).toBe('-_-_AAE')
    expect([...new Uint8Array(fromBase64url(encoded))]).toEqual([...bytes])
  })
})

describe('passkey options from the API (#657)', () => {
  test('request options decode the challenge and allowed credentials and keep the rest', () => {
    const options = requestOptions({ challenge: toBase64url(new TextEncoder().encode('challenge')), rpId: 'example.com', timeout: 300000, userVerification: 'preferred', allowCredentials: [{ type: 'public-key', id: toBase64url(new TextEncoder().encode('cred')), transports: ['internal'] }] })
    expect(text(options.challenge as ArrayBuffer)).toBe('challenge')
    expect(options.rpId).toBe('example.com')
    expect(options.allowCredentials).toHaveLength(1)
    expect(text(options.allowCredentials![0]!.id as ArrayBuffer)).toBe('cred')
    expect(options.allowCredentials![0]!.transports).toEqual(['internal'])
  })

  test('creation options decode the challenge, the user id and the excluded credentials', () => {
    const options = creationOptions({ challenge: toBase64url(new TextEncoder().encode('c')), rp: { name: 'Site', id: 'example.com' }, user: { id: toBase64url(new TextEncoder().encode('0f8d')), name: 'admin', displayName: 'admin' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], excludeCredentials: [{ type: 'public-key', id: toBase64url(new TextEncoder().encode('old')) }] })
    expect(text(options.user.id as ArrayBuffer)).toBe('0f8d')
    expect(options.user.name).toBe('admin')
    expect(text(options.excludeCredentials![0]!.id as ArrayBuffer)).toBe('old')
    expect(options.rp).toEqual({ name: 'Site', id: 'example.com' })
  })
})

describe('passkey ceremonies (#657)', () => {
  let webAuthn: FakeWebAuthn | undefined

  afterEach(() => {
    webAuthn?.restore()
    webAuthn = undefined
  })

  test('signing in sends the assertion as base64url JSON the API can read', async () => {
    webAuthn = installWebAuthn()
    webAuthn.get.mockResolvedValue(assertionCredential())
    const json = await getPasskey({ challenge: 'Y2g', rpId: 'example.com' })
    expect(webAuthn.get).toHaveBeenCalledWith({ publicKey: expect.objectContaining({ rpId: 'example.com' }) })
    expect(json).toEqual({
      id: 'Y3JlZA',
      rawId: toBase64url(new TextEncoder().encode('cred')),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON: toBase64url(new TextEncoder().encode('{"type":"webauthn.get"}')),
        authenticatorData: toBase64url(new TextEncoder().encode('auth')),
        signature: toBase64url(new TextEncoder().encode('sig')),
        userHandle: toBase64url(new TextEncoder().encode('user')),
      },
    })
  })

  test('adding a passkey sends the attestation and its transports', async () => {
    webAuthn = installWebAuthn()
    webAuthn.create.mockResolvedValue(attestationCredential())
    const json = await createPasskey({ challenge: 'Y2g', rp: { name: 'Site' }, user: { id: 'dQ', name: 'a', displayName: 'a' }, pubKeyCredParams: [] })
    expect(json.response).toEqual({
      clientDataJSON: toBase64url(new TextEncoder().encode('{"type":"webauthn.create"}')),
      attestationObject: toBase64url(new TextEncoder().encode('att')),
      transports: ['internal', 'hybrid'],
    })
    expect(json).not.toHaveProperty('authenticatorAttachment')
  })

  test.each([
    ['NotAllowedError', 'The passkey wasn\'t used. Try again, or use a code instead.', true],
    ['AbortError', 'The passkey wasn\'t used. Try again, or use a code instead.', true],
    ['InvalidStateError', 'This passkey is already on your account.', false],
    ['SecurityError', 'Passkeys aren\'t set up for this address. Use a code instead, and tell the site\'s admin.', false],
    ['UnknownError', 'The passkey couldn\'t be used. Try again, or use a code instead.', false],
  ])('a browser %s is said in words', async (name, message, cancelled) => {
    webAuthn = installWebAuthn()
    webAuthn.get.mockRejectedValue(Object.assign(new Error('x'), { name }))
    const error = await getPasskey({ challenge: 'Y2g' }).catch(caught => caught)
    expect(error).toBeInstanceOf(PasskeyError)
    expect(error.message).toBe(message)
    expect(error.cancelled).toBe(cancelled)
  })

  test('a browser that answers nothing counts as cancelled', async () => {
    webAuthn = installWebAuthn()
    webAuthn.get.mockResolvedValue(null)
    await expect(getPasskey({ challenge: 'Y2g' })).rejects.toMatchObject({ cancelled: true })
  })

  test('a browser with no WebAuthn says so and asks nothing', async () => {
    const restore = removeWebAuthn()
    webAuthn = { restore } as FakeWebAuthn
    expect(canUsePasskeys()).toBe(false)
    await expect(getPasskey({ challenge: 'Y2g' })).rejects.toThrow(NO_PASSKEY_SUPPORT)
    await expect(createPasskey({ challenge: 'Y2g', user: { id: 'dQ' } })).rejects.toThrow(NO_PASSKEY_SUPPORT)
  })
})
