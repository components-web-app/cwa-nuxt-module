// Idle timeout settings and the requests to sign a user out everywhere.
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import { userIdOf } from '#cwa/api/auth/two-factor'

type SessionsApi = Pick<Cwa, 'cwaFetch'>

const TIMEOUT = 15000

export const IDLE_TIMEOUT_SETTING = 'idleTimeoutMinutes'
export const IDLE_TIMEOUT_DEFAULT_MINUTES = 30
export const IDLE_TIMEOUT_CHOICES = [5, 10, 15, 30, 60, 120, 240, 480, 720, 1440]
export const IDLE_TIMEOUT_ROLES_SETTING = 'idleTimeoutRoles'
export const IDLE_TIMEOUT_ROLES = [
  { label: 'Users', value: 'ROLE_USER' },
  { label: 'Content editors', value: 'ROLE_CMS_EDITOR' },
  { label: 'Content admins', value: 'ROLE_CMS_ADMIN' },
  { label: 'User admins', value: 'ROLE_USER_ADMIN' },
  { label: 'Admins', value: 'ROLE_ADMIN' },
  { label: 'Super admins', value: 'ROLE_SUPER_ADMIN' },
]

export function idleTimeoutRolesOf(stored: unknown): string[] {
  const listed = typeof stored === 'string' ? stored.split(',').map(role => role.trim()) : []
  return IDLE_TIMEOUT_ROLES.map(({ value }) => value).filter(role => listed.includes(role))
}

export function storedIdleTimeoutRoles(roles: string[] | null | undefined): string | null {
  const chosen = idleTimeoutRolesOf((roles ?? []).join(','))
  return chosen.length ? chosen.join(',') : null
}

function post($cwa: SessionsApi, path: string) {
  return $cwa.cwaFetch.fetch<undefined>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: {}, retry: 0, timeout: TIMEOUT })
}

export function signOutEverywhere($cwa: SessionsApi) {
  return post($cwa, '/me/sign_out_everywhere')
}

export function signUserOutEverywhere($cwa: SessionsApi, userIri: string) {
  return post($cwa, `/users/${encodeURIComponent(userIdOf(userIri))}/sign_out_everywhere`)
}

export function signOutEverywhereRefusal(caught: unknown) {
  const error = caught as FetchError | undefined
  const reason = (error?.data as { reason?: unknown } | undefined)?.reason
  switch (error?.statusCode) {
    case undefined:
    case 0:
      return 'You\'re offline, or the site didn\'t answer. Nobody was signed out. Check your connection, then try again.'
    case 401:
      return 'Your session has ended. Sign in again, then try again.'
    case 403:
      return reason === 'cannot_manage_user'
        ? 'You can\'t manage this user, so you can\'t sign them out.'
        : 'Only a user admin can sign someone else out everywhere.'
    case 404:
      return 'This user no longer exists. Reload the list.'
  }
  return 'Something went wrong on the server. Nobody was signed out. Try again.'
}

export function idleMinutesLabel(minutes: number) {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440
    return `${days} ${days === 1 ? 'day' : 'days'}`
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  }
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}
