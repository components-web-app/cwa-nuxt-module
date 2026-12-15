// Gives the reason a control is blocked for someone who can't publish.
import type { ComputedRef } from 'vue'

export const PUBLISH_REASON = 'Someone who can publish needs to do this.'

export function publishBlocked($cwa: { auth?: { canPublish?: ComputedRef<boolean> } }) {
  return $cwa.auth?.canPublish?.value === false ? PUBLISH_REASON : undefined
}
