// Tells whether a violation says a related resource no longer exists.
import type { CwaViolationError } from '../storage/stores/error/state'

export const UNRESOLVABLE_RELATION_CODE = '5c2e9a7d-3f1b-4e86-a0d4-8b7c6e1f2a93'

export function isUnresolvableRelation({ property, message, code }: CwaViolationError, field: string, iri: string) {
  return code === UNRESOLVABLE_RELATION_CODE && property === field && message === `The item "${iri}" does not exist.`
}
