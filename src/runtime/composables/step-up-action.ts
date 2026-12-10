import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import type { CwaConfirmFactor, CwaConfirmOptions } from '#cwa/composables/cwa-confirm'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import type { SsoStepUp } from '#cwa/composables/sso-step-up'
import { needsSsoReauthentication } from '#cwa/api/sso'
import { stepUpPassword, stepUpRefusal } from '#cwa/api/two-factor'

export interface StepUpProof {
  password: string
  twoFactorCode?: CwaConfirmFactor
}

export type StepUpOutcome<T> = { kind: 'done', value: T } | { kind: 'stopped' } | { kind: 'failed', error: unknown }

export interface StepUpAction<T> {
  step: SsoStepUp
  confirm: Omit<CwaConfirmOptions, 'password' | 'typed'>
  send: (proof: StepUpProof) => Promise<T>
}

export function useStepUpAction() {
  const $cwa = useCwa()
  const confirm = useCwaConfirm()
  const stepUp = useSsoStepUp()

  return async function <T>({ step, confirm: options, send }: StepUpAction<T>): Promise<StepUpOutcome<T>> {
    if (!await stepUp.ready(step)) {
      return { kind: 'stopped' }
    }
    let outcome = { kind: 'stopped' } as StepUpOutcome<T>
    await confirm({
      ...options,
      password: stepUpPassword($cwa, {
        submit: async (password, twoFactorCode) => {
          try {
            outcome = { kind: 'done', value: await send({ password, twoFactorCode }) }
            return undefined
          }
          catch (error) {
            const refusal = stepUpRefusal(error, twoFactorCode ? 'code' : 'password')
            if (refusal) {
              return refusal
            }
            outcome = { kind: 'failed', error }
            return undefined
          }
        },
      }, $cwa.auth.user),
    })
    if (outcome.kind === 'failed' && needsSsoReauthentication(outcome.error)) {
      await stepUp.reauthenticate(step)
      return { kind: 'stopped' }
    }
    return outcome
  }
}
