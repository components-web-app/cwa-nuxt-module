import { describe, expect, test } from 'vitest'
import { CwaServices } from '#cwa/cwa-services'
import { findFailedFieldSaver, registerFieldSaver } from './field-savers'
import type { FieldSaver } from './field-savers'

const LIVE = '/component/html_contents/live'
const DRAFT = '/component/html_contents/draft'

function owner() {
  return {
    services: new CwaServices(),
    resources: { isIriPublishableEquivalent: (a: string, b: string) => [a, b].sort().join() === [DRAFT, LIVE].sort().join() },
  }
}

const failing = (iri: string | undefined, field = 'html'): FieldSaver => ({ iri: () => iri, field, failure: { reset: () => {} } })

describe('findFailedFieldSaver, which the bar status asks for a failed field\'s Retry and Reset', () => {
  test('finds a failed saver on the IRI shown', () => {
    const cwa = owner()
    const saver = failing(DRAFT)
    registerFieldSaver(cwa, saver)

    expect(findFailedFieldSaver(cwa, DRAFT, 'html')).toBe(saver)
  })

  test('counts a draft and its published version as one, so a saver still on the live IRI is found for the draft shown', () => {
    const cwa = owner()
    const onLive = failing(LIVE)
    registerFieldSaver(cwa, onLive)

    expect(findFailedFieldSaver(cwa, DRAFT, 'html')).toBe(onLive)
    expect(findFailedFieldSaver(cwa, '/component/html_contents/other', 'html')).toBeUndefined()
  })

  test('finds nothing for another field, a saver that has not failed, a saver with no IRI, or no IRI shown', () => {
    const cwa = owner()
    registerFieldSaver(cwa, failing(DRAFT, 'title'))
    registerFieldSaver(cwa, { iri: () => DRAFT, field: 'html' })
    registerFieldSaver(cwa, failing(undefined))

    expect(findFailedFieldSaver(cwa, DRAFT, 'html')).toBeUndefined()
    expect(findFailedFieldSaver(cwa, undefined, 'title')).toBeUndefined()
  })

  test('forgets a saver once it is unregistered', () => {
    const cwa = owner()
    const unregister = registerFieldSaver(cwa, failing(DRAFT))
    unregister()

    expect(findFailedFieldSaver(cwa, DRAFT, 'html')).toBeUndefined()
  })
})
