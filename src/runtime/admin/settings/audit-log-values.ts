// Words for the security log: event groups, actors, targets, reasons and results.
import type { AuditEvent, AuditLogEntry } from '#cwa/api/reports/audit-log'
import { assistantAuthor } from '#cwa/admin/account/assistant-author'
import { humanise } from '#cwa/admin/settings/change-history-values'

export const AUDIT_EVENT_GROUPS: { group: string, events: AuditEvent[] }[] = [
  { group: 'Signing in', events: ['sign_in', 'sign_out', 'sign_out_everywhere', 'session_refresh'] },
  { group: 'Linked accounts', events: ['sso_linked', 'sso_unlinked'] },
  { group: 'Password and email', events: ['password_changed', 'password_reset_requested', 'password_reset_completed', 'email_address_change_requested', 'email_address_changed'] },
  { group: 'Users', events: ['user_created', 'username_changed', 'user_enabled', 'user_disabled', 'user_deleted', 'user_forgotten', 'user_roles_changed'] },
  { group: 'Personal data', events: ['personal_data_exported'] },
  { group: 'Acting as another user', events: ['impersonation_started', 'impersonation_ended'] },
  { group: 'Two-factor', events: ['two_factor_enabled', 'two_factor_disabled', 'two_factor_reset', 'two_factor_locked', 'step_up'] },
  { group: 'Assistants', events: ['assistant_connected', 'assistant_live_changes_enabled', 'assistant_live_changes_disabled', 'assistant_disconnected'] },
  { group: 'Settings', events: ['site_setting_changed'] },
  { group: 'Access', events: ['access_denied'] },
]

const EVENT_WORDS: Record<string, string> = {
  sign_in: 'Signed in',
  sign_out: 'Signed out',
  sign_out_everywhere: 'Signed out everywhere',
  session_refresh: 'Session ended',
  personal_data_exported: 'Personal data downloaded',
  user_forgotten: 'User forgotten',
  impersonation_started: 'Started acting as another user',
  impersonation_ended: 'Stopped acting as another user',
  password_changed: 'Password changed',
  password_reset_requested: 'Password reset requested',
  password_reset_completed: 'Password reset',
  email_address_change_requested: 'Email change requested',
  email_address_changed: 'Email changed',
  user_created: 'User created',
  user_enabled: 'User enabled',
  user_disabled: 'User disabled',
  user_deleted: 'User deleted',
  user_roles_changed: 'Roles changed',
  username_changed: 'Username changed',
  two_factor_enabled: 'Two-factor turned on',
  two_factor_disabled: 'Two-factor turned off',
  two_factor_reset: 'Two-factor reset',
  two_factor_locked: 'Two-factor locked',
  step_up: 'Confirmation code wrong',
  assistant_connected: 'Assistant connected',
  assistant_live_changes_enabled: 'Assistant live changes turned on',
  assistant_live_changes_disabled: 'Assistant live changes turned off',
  assistant_disconnected: 'Assistant disconnected',
  site_setting_changed: 'Site setting changed',
  sso_linked: 'Linked account added',
  sso_unlinked: 'Linked account removed',
  access_denied: 'Access refused',
}

const FAILED_EVENT_WORDS: Record<string, string> = {
  sign_in: 'Sign-in failed',
}

const REASON_TITLED_EVENTS = new Set(['session_refresh'])

const NEUTRAL_FAILURE_EVENTS = new Set(['session_refresh'])

const IMPERSONATION_EVENTS = new Set(['impersonation_started', 'impersonation_ended'])

const DELETED_USER = /^deleted-user-[\da-f]+$/
const FORGOTTEN_USER = 'forgotten-user'

const REASON_WORDS: Record<string, string> = {
  idle_timeout: 'Session ended after inactivity',
  session_revoked: 'Session ended',
  invalid_credentials: 'Wrong username or password',
  account_status: 'Account disabled or not verified',
  too_many_attempts: 'Too many attempts',
  too_many_requests: 'Too many requests',
  invalid_code: 'Wrong two-factor code',
  two_factor_locked: 'Too many wrong two-factor codes',
  user: 'Disconnected by the user',
  host_removed: 'Its address was removed from the allowed list',
  password_changed: 'Password changed',
  account_disabled: 'Account disabled',
  refresh_refused: 'Its sign-in was refused',
  two_factor_changed: 'Two-factor sign-in changed',
  token_reused: 'Its sign-in token was reused',
  link_required: 'Account not linked to this provider yet',
  email_not_verified: 'Email address not verified',
  session_expired: 'Session reached its maximum length',
  forbidden: 'Not allowed',
  invalid_token: 'Sign-in token refused',
}

const PROVIDER_NAMES: Record<string, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
  github: 'GitHub',
}

const SSO_SIGN_IN = 'sso_'

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
  [/\bOPR\/(\d+)/, 'Opera'],
  [/\bSamsungBrowser\/(\d+)/, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
  [/\b(?:Chrome|CriOS)\/(\d+)/, 'Chrome'],
  [/\bVersion\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari\//, 'Safari'],
]

const SYSTEMS: [RegExp, string][] = [
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
]

const SHORT_AGENT = 40

export function isAssistantEvent(event: string) {
  return event.startsWith('assistant_')
}

export function isDeletedUser(name: string | null | undefined): boolean {
  return !!name && (DELETED_USER.test(name) || name === FORGOTTEN_USER)
}

export function userWords(name: string): string {
  return isDeletedUser(name) ? 'Deleted user' : name
}

function hasReasonInTitle(entry: Pick<AuditLogEntry, 'event'>): boolean {
  return REASON_TITLED_EVENTS.has(entry.event)
}

export function eventWords(entry: Pick<AuditLogEntry, 'event' | 'outcome'> & Partial<Pick<AuditLogEntry, 'reason'>>): string {
  const failed = entry.outcome === 'failure' ? FAILED_EVENT_WORDS[entry.event] : undefined
  const reasoned = hasReasonInTitle(entry) && entry.reason ? REASON_WORDS[entry.reason] : undefined
  return failed ?? reasoned ?? EVENT_WORDS[entry.event] ?? humanise(entry.event)
}

export function entryResult(entry: Pick<AuditLogEntry, 'event' | 'outcome'>): 'success' | 'failure' | 'neutral' {
  if (entry.outcome !== 'failure') {
    return 'success'
  }
  return NEUTRAL_FAILURE_EVENTS.has(entry.event) ? 'neutral' : 'failure'
}

export function entryReason(entry: Pick<AuditLogEntry, 'event' | 'reason'>): string | undefined {
  return hasReasonInTitle(entry) ? undefined : reasonWords(entry.reason)
}

export function reasonWords(reason: string | null | undefined): string | undefined {
  return reason ? REASON_WORDS[reason] ?? humanise(reason) : undefined
}

function providerId(entry: Pick<AuditLogEntry, 'event' | 'reason'>): string | undefined {
  if (!entry.reason) {
    return undefined
  }
  if (entry.event === 'sso_linked' || entry.event === 'sso_unlinked') {
    return entry.reason
  }
  return entry.reason.startsWith(SSO_SIGN_IN) ? entry.reason.slice(SSO_SIGN_IN.length) : undefined
}

export function entryProvider(entry: Pick<AuditLogEntry, 'event' | 'reason'>): string | undefined {
  const id = providerId(entry)
  return id ? PROVIDER_NAMES[id] ?? humanise(id) : undefined
}

function reasonMention(entry: AuditLogEntry): string | undefined {
  const provider = entryProvider(entry)
  if (!provider) {
    return entryReason(entry)
  }
  return entry.event === 'sign_in' ? `with ${provider}` : provider
}

export function actedByAssistant(entry: Pick<AuditLogEntry, 'event' | 'assistant' | 'source'>): boolean {
  return entry.source ? entry.source === 'assistant' : !!entry.assistant && !isAssistantEvent(entry.event)
}

export function entryImpersonator(entry: Pick<AuditLogEntry, 'impersonatedBy'>): string | undefined {
  if (!entry.impersonatedBy) {
    return undefined
  }
  return entry.impersonatedBy.label ? userWords(entry.impersonatedBy.label) : 'A user with no username'
}

export function entryPerson(entry: Pick<AuditLogEntry, 'event' | 'actor' | 'assistant' | 'source' | 'impersonatedBy'>): string {
  const actor = entryActor(entry)
  const impersonator = entryImpersonator(entry)
  return impersonator ? `${actor} (${impersonator} acting as them)` : actor
}

export function entryActor(entry: Pick<AuditLogEntry, 'event' | 'actor' | 'assistant' | 'source'>): string {
  const username = entry.actor?.username ? userWords(entry.actor.username) : undefined
  if (entry.source === 'console') {
    return 'Console'
  }
  if (actedByAssistant(entry)) {
    return assistantAuthor(entry.assistant?.name, username)
  }
  if (username) {
    return username
  }
  return entry.actor ? 'A user with no username' : 'Not signed in'
}

export function targetName(entry: Pick<AuditLogEntry, 'target'>): string | undefined {
  return entry.target?.label ? userWords(entry.target.label) : undefined
}

function targetMention(entry: AuditLogEntry): string | undefined {
  const name = targetName(entry)
  if (!name || entry.target?.type !== 'User') {
    return name
  }
  if (IMPERSONATION_EVENTS.has(entry.event)) {
    return `as ${name}`
  }
  return entry.target['@id'] !== entry.actor?.['@id'] ? `for ${name}` : undefined
}

export function entryAssistantName(entry: Pick<AuditLogEntry, 'event' | 'assistant'>): string | undefined {
  return entry.assistant && isAssistantEvent(entry.event) ? entry.assistant.name || 'An assistant' : undefined
}

export function isUnknownUsername(entry: Pick<AuditLogEntry, 'target' | 'attemptFingerprint'>): boolean {
  return !entry.target?.['@id'] && !!entry.attemptFingerprint
}

export function entrySummary(entry: AuditLogEntry): string {
  return [
    entryPerson(entry),
    entryAssistantName(entry),
    targetMention(entry),
    isUnknownUsername(entry) ? 'Unknown username' : undefined,
    reasonMention(entry),
  ].filter(Boolean).join(' · ')
}

export function browserName(userAgent: string | null | undefined): string | undefined {
  const agent = userAgent?.trim()
  if (!agent) {
    return undefined
  }
  const browser = BROWSERS.map(([pattern, name]) => [pattern.exec(agent), name] as const).find(([found]) => found)
  const system = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1]
  if (browser) {
    const named = `${browser[1]} ${browser[0]![1]}`
    return system ? `${named} on ${system}` : named
  }
  return agent.length > SHORT_AGENT ? `${agent.slice(0, SHORT_AGENT - 1).trimEnd()}…` : agent
}

export function targetTypeWords(type: string | null | undefined): string {
  return type ? humanise(type) : 'Item'
}
