// Writes the signed-in user's own account, asking for their password and two-factor code when the API wants them.
import type Cwa from '#cwa/cwa'
import type { CwaConfirmFactor, CwaConfirmOptions, CwaConfirmRefused } from '#cwa/types/confirm'
import { writeOwnUser } from './own-user-write'
import type { OwnUserWriteResult } from './own-user-write'
import { stepUpPassword, stepUpRefusal, TWO_FACTOR_CODE } from '#cwa/api/auth/two-factor'

export interface OwnUserStepUp {
  description: string
  go: string
}

function codeRefusal({ error }: OwnUserWriteResult, code?: CwaConfirmFactor): CwaConfirmRefused | undefined {
  const refusal = error ? stepUpRefusal(error, code ? 'code' : 'password') : undefined
  return refusal?.twoFactor ? refusal : undefined
}

function shown(result: OwnUserWriteResult, refused: CwaConfirmRefused | undefined): OwnUserWriteResult {
  return refused ? { ...result, failure: undefined } : result
}

export async function writeOwnUserWithStepUp($cwa: Cwa, confirm: (options: CwaConfirmOptions) => Promise<boolean>, data: Record<string, unknown> & { oldPassword?: string }, fields: string[], ask: OwnUserStepUp) {
  let result = await writeOwnUser($cwa, data, fields)
  let refused = codeRefusal(result)
  if (result.user || !refused) {
    return shown(result, refused)
  }
  await confirm({
    title: 'Confirm it\'s you',
    description: ask.description,
    keep: 'Cancel',
    go: ask.go,
    tone: 'accent',
    password: stepUpPassword($cwa, {
      given: data.oldPassword ?? '',
      error: refused,
      submit: async (_password, code) => {
        result = await writeOwnUser($cwa, { ...data, ...(code === undefined ? {} : { [TWO_FACTOR_CODE]: code }) }, fields)
        refused = codeRefusal(result, code)
        return result.user ? undefined : refused
      },
    }),
  })
  return shown(result, refused)
}
