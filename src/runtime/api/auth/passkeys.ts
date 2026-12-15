// Runs WebAuthn passkey ceremonies and converts their options and credentials to and from JSON.
import type { PasskeyCredentialJson } from './two-factor'

export class PasskeyError extends Error {
  constructor(message: string, public readonly cancelled = false) {
    super(message)
  }
}

export const NO_PASSKEY_SUPPORT = 'This browser can\'t use passkeys. Use a code instead, or try another browser.'
const CANCELLED = 'The passkey wasn\'t used. Try again, or use a code instead.'

export function toBase64url(bytes: ArrayBuffer | ArrayBufferView) {
  const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let binary = ''
  for (const byte of view) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64url(text: string) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes.buffer
}

type Descriptor = { id: string, type?: string, transports?: string[] }

function descriptors(list: unknown) {
  return Array.isArray(list) ? (list as Descriptor[]).map(item => ({ ...item, type: 'public-key' as const, id: fromBase64url(item.id) })) : undefined
}

export function requestOptions(json: Record<string, unknown>): PublicKeyCredentialRequestOptions {
  const { challenge, allowCredentials, ...rest } = json
  return { ...rest, challenge: fromBase64url(String(challenge)), allowCredentials: descriptors(allowCredentials) } as PublicKeyCredentialRequestOptions
}

export function creationOptions(json: Record<string, unknown>): PublicKeyCredentialCreationOptions {
  const { challenge, user, excludeCredentials, ...rest } = json
  const owner = user as { id: string, name: string, displayName: string }
  return {
    ...rest,
    challenge: fromBase64url(String(challenge)),
    user: { ...owner, id: fromBase64url(owner.id) },
    excludeCredentials: descriptors(excludeCredentials),
  } as PublicKeyCredentialCreationOptions
}

function encoded(value: ArrayBuffer | null | undefined) {
  return value ? toBase64url(value) : undefined
}

export function credentialJson(credential: PublicKeyCredential): PasskeyCredentialJson {
  const response = credential.response as AuthenticatorResponse & Partial<AuthenticatorAssertionResponse & AuthenticatorAttestationResponse>
  const body: Record<string, unknown> = { clientDataJSON: toBase64url(response.clientDataJSON) }
  if (response.authenticatorData) {
    body.authenticatorData = encoded(response.authenticatorData)
    body.signature = encoded(response.signature)
    const userHandle = encoded(response.userHandle)
    if (userHandle) {
      body.userHandle = userHandle
    }
  }
  if (response.attestationObject) {
    body.attestationObject = encoded(response.attestationObject)
    body.transports = typeof response.getTransports === 'function' ? response.getTransports() : []
  }
  return {
    id: credential.id,
    rawId: toBase64url(credential.rawId),
    type: credential.type,
    response: body,
    clientExtensionResults: typeof credential.getClientExtensionResults === 'function' ? credential.getClientExtensionResults() : {},
    ...(credential.authenticatorAttachment ? { authenticatorAttachment: credential.authenticatorAttachment } : {}),
  }
}

export function canUsePasskeys() {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function' && !!navigator.credentials
}

function ceremonyError(error: unknown) {
  const name = (error as { name?: string } | undefined)?.name
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return new PasskeyError(CANCELLED, true)
  }
  if (name === 'InvalidStateError') {
    return new PasskeyError('This passkey is already on your account.')
  }
  if (name === 'SecurityError') {
    return new PasskeyError('Passkeys aren\'t set up for this address. Use a code instead, and tell the site\'s admin.')
  }
  if (name === 'NotSupportedError') {
    return new PasskeyError(NO_PASSKEY_SUPPORT)
  }
  return new PasskeyError('The passkey couldn\'t be used. Try again, or use a code instead.')
}

async function ceremony(run: () => Promise<Credential | null>) {
  if (!canUsePasskeys()) {
    throw new PasskeyError(NO_PASSKEY_SUPPORT)
  }
  let credential: Credential | null
  try {
    credential = await run()
  }
  catch (error) {
    throw ceremonyError(error)
  }
  if (!credential) {
    throw new PasskeyError(CANCELLED, true)
  }
  return credentialJson(credential as PublicKeyCredential)
}

export function getPasskey(options: Record<string, unknown>) {
  return ceremony(() => navigator.credentials.get({ publicKey: requestOptions(options) }))
}

export function createPasskey(options: Record<string, unknown>) {
  return ceremony(() => navigator.credentials.create({ publicKey: creationOptions(options) }))
}
