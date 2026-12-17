// Runs an action behind the password and second-factor step-up, signing an SSO-only user in again when needed.
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import type { CwaConfirmFactor, CwaConfirmOptions, CwaConfirmRefused, CwaConfirmTwoFactor } from '#cwa/types/confirm'
import { useSsoStepUp } from '#cwa/composables/internal/sso-step-up'
import type { SsoStepUp } from '#cwa/composables/internal/sso-step-up'
import { needsSsoReauthentication } from '#cwa/api/auth/sso'
import { stepUpPassword, stepUpRefusal } from '#cwa/api/auth/two-factor'

export interface StepUpProof {
  password: string
  twoFactorCode?: CwaConfirmFactor
}

export type StepUpOutcome<T> = { kind: 'done', value: T } | { kind: 'stopped' } | { kind: 'failed', error: unknown }

export interface StepUpAction<T> {
  step: SsoStepUp
  confirm: Omit<CwaConfirmOptions, 'password' | 'typed'>
  send: (proof: StepUpProof) => Promise<T>
  given?: string
  twoFactor?: CwaConfirmTwoFactor
  passwordOnly?: boolean
}

function refusalOf(error: unknown, twoFactorCode: CwaConfirmFactor | undefined, passwordOnly: boolean): CwaConfirmRefused | undefined {
  const refusal = stepUpRefusal(error, twoFactorCode ? 'code' : 'password')
  if (!passwordOnly) {
    return refusal
  }
  return refusal?.password ? { password: refusal.password } : undefined
}

export function useStepUpAction() {
  const $cwa = useCwa()
  const confirm = useCwaConfirm()
  const stepUp = useSsoStepUp()

  return async function <T>({ step, confirm: options, send, given, twoFactor, passwordOnly = false }: StepUpAction<T>): Promise<StepUpOutcome<T>> {
    if (!await stepUp.ready(step)) {
      return { kind: 'stopped' }
    }
    let outcome = { kind: 'stopped' } as StepUpOutcome<T>
    const { twoFactor: asked, passkey, ...password } = stepUpPassword($cwa, {
      ...(given === undefined ? {} : { given }),
      ...(twoFactor ? { twoFactor } : {}),
      submit: async (password, twoFactorCode) => {
        try {
          outcome = { kind: 'done', value: await send({ password, twoFactorCode }) }
          return undefined
        }
        catch (error) {
          const refusal = refusalOf(error, twoFactorCode, passwordOnly)
          if (refusal) {
            return refusal
          }
          outcome = { kind: 'failed', error }
          return undefined
        }
      },
    }, $cwa.auth.user)
    await confirm({
      ...options,
      password: passwordOnly ? password : { ...password, twoFactor: asked, passkey },
    })
    if (outcome.kind === 'failed' && needsSsoReauthentication(outcome.error)) {
      await stepUp.reauthenticate(step)
      return { kind: 'stopped' }
    }
    return outcome
  }
}
