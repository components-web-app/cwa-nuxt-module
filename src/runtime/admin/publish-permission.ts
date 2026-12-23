// Gives the reason a control is blocked: for someone who can't publish, while an earlier version is shown, or while the resource is being published, deleted (here or in another window) or added.
import type { ComputedRef } from 'vue'

export const PUBLISH_REASON = 'Someone who can publish needs to do this.'

export function publishBlocked($cwa: { auth?: { canPublish?: ComputedRef<boolean> } }) {
  return $cwa.auth?.canPublish?.value === false ? PUBLISH_REASON : undefined
}

export const BUSY_TEXT = { publishing: 'Publishing…', deleting: 'Deleting…', adding: 'Adding…', beingDeleted: 'This component is being deleted.' } as const

export const EARLIER_VERSION = 'This is an earlier version.'

export function componentBlocked($cwa: { auth?: { canPublish?: ComputedRef<boolean> }, resources?: { viewedIri?: string } }) {
  return $cwa.resources?.viewedIri ? EARLIER_VERSION : publishBlocked($cwa)
}
