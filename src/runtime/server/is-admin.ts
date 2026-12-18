// Checks a request's roles with the API's /me on the server.
import { createApiFetcher } from './api-fetcher'

const CONTENT_ADMIN_ROLE = 'ROLE_CMS_ADMIN'
const CONTENT_EDITOR_ROLE = 'ROLE_CMS_EDITOR'

export const ADMIN_TOKEN_ROLES = ['ROLE_SUPER_ADMIN', 'ROLE_ADMIN', CONTENT_ADMIN_ROLE, CONTENT_EDITOR_ROLE]

async function reaches(cookie: string | undefined, timeout: number, roles: string[]) {
  if (!cookie) {
    return false
  }
  const { fetcher } = createApiFetcher()
  try {
    const user = await fetcher<{ roles?: unknown }>('/me', { headers: { cookie }, timeout })
    return Array.isArray(user?.roles) && roles.some(role => (user.roles as unknown[]).includes(role))
  }
  catch {
    return false
  }
}

export function isAdmin(cookie: string | undefined, timeout: number) {
  return reaches(cookie, timeout, [CONTENT_ADMIN_ROLE])
}

export function canEdit(cookie: string | undefined, timeout: number) {
  return reaches(cookie, timeout, [CONTENT_ADMIN_ROLE, CONTENT_EDITOR_ROLE])
}
