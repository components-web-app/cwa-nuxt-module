// State of the auth store: the signed-in user, their roles and whether the session ended.
import { reactive } from 'vue'
import type { CwaResource } from '../../../resources/resource-utils'

export enum CwaUserRoles {
  SUPER_ADMIN = 'ROLE_SUPER_ADMIN',
  ADMIN = 'ROLE_ADMIN',
  CMS_ADMIN = 'ROLE_CMS_ADMIN',
  CMS_EDITOR = 'ROLE_CMS_EDITOR',
  USER_ADMIN = 'ROLE_USER_ADMIN',
  ALLOWED_TO_SWITCH = 'ROLE_ALLOWED_TO_SWITCH',
  USER = 'ROLE_USER',
}

export interface CwaUser extends CwaResource {
  emailAddress: string
  enabled: boolean
  roles: (string | CwaUserRoles)[]
  username: string
  adminPreferences?: { topBar?: unknown } | null
  canDeleteSelf?: boolean
  twoFactorEnabled?: boolean
  twoFactorMethods?: string[]
  ssoOnly?: boolean
  canPublish?: boolean
  idleTimeoutMinutes?: number | null
  effectiveIdleTimeoutMinutes?: number | null
  defaultIdleTimeoutMinutes?: number | null
  sessionEndsAt?: string | null
}

export interface CwaAuthStateInterface {
  data: {
    user?: CwaUser
    sessionEnded: boolean
  }
}

export default function (): CwaAuthStateInterface {
  return {
    data: reactive({
      user: undefined,
      sessionEnded: false,
    }),
  }
}
