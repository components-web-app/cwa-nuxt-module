// Gives the reason a control is blocked: for someone who can't publish, or while an earlier version is shown.
import type { ComputedRef } from 'vue'

export const PUBLISH_REASON = 'Someone who can publish needs to do this.'

export function publishBlocked($cwa: { auth?: { canPublish?: ComputedRef<boolean> } }) {
  return $cwa.auth?.canPublish?.value === false ? PUBLISH_REASON : undefined
}

export const EARLIER_VERSION = 'This is an earlier version.'

export function componentBlocked($cwa: { auth?: { canPublish?: ComputedRef<boolean> }, resources?: { viewedIri?: string } }) {
  return $cwa.resources?.viewedIri ? EARLIER_VERSION : publishBlocked($cwa)
}
