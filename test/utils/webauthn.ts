import { vi } from 'vitest'

export interface FakeWebAuthn {
  get: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
  restore: () => void
}

export function installWebAuthn(): FakeWebAuthn {
  const credentials = { get: vi.fn(), create: vi.fn() }
  const had = Object.getOwnPropertyDescriptor(navigator, 'credentials')
  Object.defineProperty(navigator, 'credentials', { configurable: true, get: () => credentials })
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  return {
    ...credentials,
    restore() {
      if (had) {
        Object.defineProperty(navigator, 'credentials', had)
      }
      else {
        delete (navigator as unknown as Record<string, unknown>).credentials
      }
      vi.unstubAllGlobals()
    },
  }
}

export function removeWebAuthn() {
  const had = Object.getOwnPropertyDescriptor(navigator, 'credentials')
  Object.defineProperty(navigator, 'credentials', { configurable: true, get: () => undefined })
  vi.stubGlobal('PublicKeyCredential', undefined)
  return () => {
    if (had) {
      Object.defineProperty(navigator, 'credentials', had)
    }
    else {
      delete (navigator as unknown as Record<string, unknown>).credentials
    }
    vi.unstubAllGlobals()
  }
}

export function bytes(text: string) {
  return new TextEncoder().encode(text).buffer
}

export function assertionCredential() {
  return {
    id: 'Y3JlZA',
    rawId: bytes('cred'),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: { clientDataJSON: bytes('{"type":"webauthn.get"}'), authenticatorData: bytes('auth'), signature: bytes('sig'), userHandle: bytes('user') },
    getClientExtensionResults: () => ({}),
  }
}

export function attestationCredential() {
  return {
    id: 'bmV3',
    rawId: bytes('new'),
    type: 'public-key',
    authenticatorAttachment: null,
    response: { clientDataJSON: bytes('{"type":"webauthn.create"}'), attestationObject: bytes('att'), getTransports: () => ['internal', 'hybrid'] },
    getClientExtensionResults: () => ({}),
  }
}
