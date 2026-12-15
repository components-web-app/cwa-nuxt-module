import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { CwaConfirmOptions, CwaConfirmPassword } from '#cwa/types/confirm'
import { useStepUpAction } from './step-up-action'

const { confirm, ready, reauthenticate, auth } = vi.hoisted(() => ({
  confirm: vi.fn(),
  ready: vi.fn(),
  reauthenticate: vi.fn(),
  auth: { user: undefined as Record<string, unknown> | undefined },
}))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => ({ auth, cwaFetch: { fetch: vi.fn() } }) }))
vi.mock('#cwa/composables/public/cwa-confirm', () => ({ useCwaConfirm: () => confirm }))
vi.mock('#cwa/composables/sso-step-up', () => ({ useSsoStepUp: () => ({ ready, reauthenticate }) }))

const STEP = { button: 'Turn off', hash: '#security' }
const CONFIRM = { title: 'Turn off two-factor sign-in', go: 'Turn off', keep: 'Cancel' }

function refused(violations: { propertyPath: string, message: string, payload?: unknown }[]) {
  return { statusCode: 422, data: { violations } }
}

const WRONG_PASSWORD = refused([{ propertyPath: 'password', message: 'That password is wrong.' }])
const CODE_ASKED = refused([{ propertyPath: 'twoFactorCode', message: 'Confirm with a code.', payload: { methods: ['totp'] } }])
const SSO_PROOF_STALE = { statusCode: 403, data: { reason: 'sso_reauthentication_required' } }

let answers: [string, unknown?][]
let asked: CwaConfirmPassword | undefined
let refusals: unknown[]

beforeEach(() => {
  confirm.mockReset()
  ready.mockReset().mockResolvedValue(true)
  reauthenticate.mockReset().mockResolvedValue(false)
  auth.user = { '@id': '/_/users/1' }
  answers = []
  asked = undefined
  refusals = []
  confirm.mockImplementation(async ({ password }: CwaConfirmOptions) => {
    asked = password
    for (const [given, code] of answers) {
      const refusal = await password!.submit(given, code as never)
      refusals.push(refusal)
      if (refusal === undefined) {
        return true
      }
    }
    return false
  })
})

describe('useStepUpAction', () => {
  test('asks nothing and sends nothing when the linked-account sign-in again is not ready', async () => {
    ready.mockResolvedValue(false)
    const send = vi.fn()
    expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send })).toEqual({ kind: 'stopped' })
    expect(ready).toHaveBeenCalledExactlyOnceWith(STEP)
    expect(confirm).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  test('opens the confirm with its options and answers what the send returned with the proof given', async () => {
    answers = [['secret']]
    const send = vi.fn().mockResolvedValue('sent')
    expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send })).toEqual({ kind: 'done', value: 'sent' })
    expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(CONFIRM))
    expect(send).toHaveBeenCalledExactlyOnceWith({ password: 'secret', twoFactorCode: undefined })
  })

  test('keeps the dialog open on a wrong password, then a code refusal read as a code check, until it is sent', async () => {
    answers = [['wrong'], ['secret'], ['secret', '123456']]
    const send = vi.fn()
      .mockRejectedValueOnce(WRONG_PASSWORD)
      .mockRejectedValueOnce(CODE_ASKED)
      .mockResolvedValueOnce(undefined)
    expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send })).toEqual({ kind: 'done', value: undefined })
    expect(refusals).toEqual([
      { password: 'That password is wrong.' },
      { twoFactor: { methods: ['totp'], message: 'Confirm with a code.' } },
      undefined,
    ])
    expect(send).toHaveBeenLastCalledWith({ password: 'secret', twoFactorCode: '123456' })
  })

  test('is stopped when the dialog is cancelled', async () => {
    const send = vi.fn()
    expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send })).toEqual({ kind: 'stopped' })
    expect(send).not.toHaveBeenCalled()
  })

  test('closes the dialog and answers the failure for anything that is not a refusal', async () => {
    answers = [['secret']]
    const error = { statusCode: 500 }
    expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn().mockRejectedValue(error) })).toEqual({ kind: 'failed', error })
    expect(refusals).toEqual([undefined])
    expect(reauthenticate).not.toHaveBeenCalled()
  })

  test('a stale linked-account proof sends them to sign in again and is stopped, never a failure', async () => {
    answers = [['']]
    expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn().mockRejectedValue(SSO_PROOF_STALE) })).toEqual({ kind: 'stopped' })
    expect(reauthenticate).toHaveBeenCalledExactlyOnceWith(STEP)
  })

  test('someone who signs in with linked accounts only is never asked for a password', async () => {
    auth.user = { '@id': '/_/users/1', 'ssoOnly': true }
    await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn() })
    expect(asked?.given).toBe('')
  })

  test('a given password is kept, and the second factor starts from the methods passed', async () => {
    auth.user = { '@id': '/_/users/1', 'ssoOnly': true, 'twoFactorEnabled': true, 'twoFactorMethods': ['totp'] }
    await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn(), given: 'typed', twoFactor: { methods: ['passkey'] } })
    expect(asked?.given).toBe('typed')
    expect(asked?.twoFactor).toEqual({ methods: ['passkey'] })
  })

  test('asks for the signed-in user\'s own second factor, with a passkey to offer', async () => {
    auth.user = { '@id': '/_/users/1', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'passkey'] }
    await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn() })
    expect(asked?.twoFactor).toEqual({ methods: ['totp', 'passkey'] })
    expect(asked?.passkey).toBeTypeOf('function')
  })

  describe('passwordOnly', () => {
    test('asks for no second factor, even from someone who has one', async () => {
      auth.user = { '@id': '/_/users/1', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'passkey'] }
      await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn(), passwordOnly: true })
      expect(asked).not.toHaveProperty('twoFactor')
      expect(asked).not.toHaveProperty('passkey')
    })

    test('keeps the same linked-accounts-only rule', async () => {
      auth.user = { '@id': '/_/users/1', 'ssoOnly': true }
      await useStepUpAction()({ step: STEP, confirm: CONFIRM, send: vi.fn(), passwordOnly: true })
      expect(asked?.given).toBe('')
    })

    test('keeps the dialog open only for a password refusal; a code refusal is a failure', async () => {
      answers = [['wrong'], ['secret']]
      const send = vi.fn().mockRejectedValueOnce(WRONG_PASSWORD).mockRejectedValueOnce(CODE_ASKED)
      expect(await useStepUpAction()({ step: STEP, confirm: CONFIRM, send, passwordOnly: true })).toEqual({ kind: 'failed', error: CODE_ASKED })
      expect(refusals).toEqual([{ password: 'That password is wrong.' }, undefined])
    })
  })
})
