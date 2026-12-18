// Puts a refused write's violations on the bar fields that hold them, leaving the rest to toast.
import type Cwa from '#cwa/cwa'
import { violationField } from '#cwa/admin/saving/field-states'
import { writeFieldStates } from '#cwa/resources/field-state-writer'
import { isNewResource, NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import type { CwaErrorEvent, CwaViolationError } from '#cwa/storage/stores/error/state'
import type { ApiResourceEvent } from '#cwa/resources/resources-manager'

export interface BarFields {
  iri: () => string | undefined
  fields: () => string[]
  show: (field: string) => void
  focus: (field: string) => void
}

export interface WriteViolations {
  bar?: BarFields
  claims: Map<number, CwaViolationError[]>
  clearing: boolean
}

function violationsOf($cwa: Cwa): WriteViolations {
  return $cwa.services.get('writeViolations', () => ({ claims: new Map(), clearing: false }))
}

export function registerBarFields($cwa: Cwa, bar: BarFields) {
  const violations = violationsOf($cwa)
  violations.bar = bar
  return () => {
    if (violations.bar === bar) {
      violations.bar = undefined
    }
  }
}

export function focusFirstField($cwa: Cwa, fields: string[]) {
  const bar = violationsOf($cwa).bar
  const first = bar && bar.fields().find(field => fields.includes(field))
  first && bar.focus(first)
}

function iriOf(event: ApiResourceEvent) {
  return (event.iri || event.endpoint).split('?')[0] as string
}

function writesTo($cwa: Cwa, event: ApiResourceEvent, current: string) {
  if (isNewResource(current)) {
    return event.endpoint === $cwa.resources.getResource(NEW_RESOURCE_IRI).value?.data?._metadata?.adding?.endpoint
  }
  return $cwa.resources.findAllPublishableIris(current).includes(iriOf(event))
}

function clearOnSave($cwa: Cwa) {
  const violations = violationsOf($cwa)
  if (violations.clearing) {
    return
  }
  violations.clearing = true
  $cwa.resourcesManager.onWriteSaved((event) => {
    const iri = iriOf(event)
    for (const each of new Set([iri, ...$cwa.resources.findAllPublishableIris(iri)])) {
      writeFieldStates(states => states.writeSaved($cwa, each))
    }
  })
}

function claim($cwa: Cwa, error: CwaErrorEvent): CwaViolationError[] {
  const violations = error.violations ?? []
  const event = error.event
  const bar = violationsOf($cwa).bar
  const current = bar?.iri()
  if (error.statusCode !== 422 || !violations.length || !event || !('data' in event) || event.onRequest || !bar || !current || !writesTo($cwa, event, current)) {
    return violations
  }
  const fields = bar.fields()
  const messages: Record<string, string> = {}
  const left: CwaViolationError[] = []
  for (const violation of violations) {
    const field = violationField(violation.property, fields)
    if (!field) {
      left.push(violation)
      continue
    }
    messages[field] ??= violation.message
  }
  const first = fields.find(field => field in messages)
  if (!first || !$cwa.resources.getResource(current).value) {
    return violations
  }
  clearOnSave($cwa)
  writeFieldStates(states => states.writeRefused($cwa, current, messages, 422, event.retry))
  bar.show(first)
  return left
}

export function unclaimedViolations($cwa: Cwa, error: CwaErrorEvent): CwaViolationError[] {
  const claimed = violationsOf($cwa).claims
  let left = claimed.get(error.timestamp)
  if (!left) {
    left = claim($cwa, error)
    claimed.set(error.timestamp, left)
  }
  return left
}
