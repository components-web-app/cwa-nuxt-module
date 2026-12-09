import type Cwa from '#cwa/cwa'
import { proofBody } from './personal-data-export'
import type { PersonalDataProof } from './personal-data-export'
import { twoFactorRefusal, userIdOf } from './two-factor'

const TIMEOUT = 30000

function post($cwa: Pick<Cwa, 'cwaFetch'>, path: string, proof: PersonalDataProof) {
  return $cwa.cwaFetch.fetch<undefined>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: proofBody(proof),
    retry: 0,
    timeout: TIMEOUT,
  })
}

export function deleteOwnAccount($cwa: Pick<Cwa, 'cwaFetch'>, proof: PersonalDataProof) {
  return post($cwa, '/me/delete', proof)
}

export function forgetUser($cwa: Pick<Cwa, 'cwaFetch'>, proof: PersonalDataProof, userIri: string) {
  return post($cwa, `/users/${encodeURIComponent(userIdOf(userIri))}/forget`, proof)
}

const FORGET_FORBIDDEN: Record<string, string> = {
  user_admin_required: 'Only a user admin can forget a user.',
  cannot_manage_user: 'You can\'t manage this user, so you can\'t forget them.',
  use_self_delete: 'You can\'t forget yourself. Delete your account in My profile instead.',
}

function isLastSuperAdmin(data: { violations?: unknown } | undefined) {
  return Array.isArray(data?.violations) && data.violations.some(violation => (violation as { propertyPath?: unknown } | null)?.propertyPath === '')
}

export function erasureRefusal(error: unknown, forgetting = false) {
  const caught = error as { statusCode?: number, data?: { reason?: unknown, violations?: unknown } }
  if (caught?.statusCode === 422 && isLastSuperAdmin(caught.data)) {
    return `${forgetting ? 'They\'re' : 'You\'re'} the last super admin. Make someone else a super admin first.`
  }
  if (caught?.statusCode === 404) {
    return forgetting ? 'This user wasn\'t found.' : 'Deleting your own account is turned off on this site. Ask a user admin.'
  }
  const reason = caught?.statusCode === 403 && typeof caught.data?.reason === 'string' ? caught.data.reason : undefined
  if (forgetting && reason && FORGET_FORBIDDEN[reason]) {
    return FORGET_FORBIDDEN[reason]
  }
  return twoFactorRefusal(error).message
}
