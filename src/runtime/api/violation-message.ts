// Words an API violation, naming a breached password by its code.
const COMPROMISED_PASSWORD_ERROR = 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d'

export interface Violation {
  code?: string | null
  message?: string
}

export function violationMessage(violation: Violation): string {
  if (violation.code === COMPROMISED_PASSWORD_ERROR) {
    return 'This password has appeared in a data breach. Choose a different one.'
  }
  return violation.message || 'This value is not valid.'
}
