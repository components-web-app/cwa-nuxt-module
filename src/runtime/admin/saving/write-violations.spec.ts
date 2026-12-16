import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive } from 'vue'
import { focusFirstField, registerBarFields, unclaimedViolations } from './write-violations'
import { ErrorType } from '#cwa/storage/stores/error/state'
import type { CwaErrorEvent, CwaViolationError } from '#cwa/storage/stores/error/state'
import { CwaResourceApiStatuses, NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import type { CwaCurrentResourceInterface } from '#cwa/storage/stores/resources/state'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'
import { fakeSetFieldState } from '../../../../test/utils/fake-field-states'

const DRAFT = '/component/images/draft'
const LIVE = '/component/images/live'
const OTHER = '/component/titles/other'
const MISSING_FILE = 'A file must be uploaded for the `file` field before publishing.'

function entry(iri: string, data: Record<string, unknown> = {}): CwaCurrentResourceInterface {
  return { apiState: { status: CwaResourceApiStatuses.SUCCESS, headers: {}, fetchedAt: 0 }, data: { '@id': iri, '@type': 'Image', '_metadata': { persisted: true }, ...data } } as CwaCurrentResourceInterface
}

let unregister: (() => void) | undefined

function setup(current: string = DRAFT, fields = ['alt', 'file']) {
  const entries = reactive<Record<string, CwaCurrentResourceInterface>>({
    [DRAFT]: entry(DRAFT, { publishedResource: LIVE }),
    [LIVE]: entry(LIVE),
    [OTHER]: entry(OTHER),
    [NEW_RESOURCE_IRI]: entry(NEW_RESOURCE_IRI, { _metadata: { persisted: false, adding: { endpoint: '/component/images' } } }),
  })
  const $cwa = {
    services: new CwaServices(),
    resources: {
      getResource: (iri: string) => computed(() => entries[iri]),
      findAllPublishableIris: (iri: string) => [DRAFT, LIVE].includes(iri) ? [DRAFT, LIVE] : [iri],
    },
    resourcesManager: {
      onWriteSaved: vi.fn((_handler: (event: { endpoint: string, data: unknown }) => void) => () => undefined),
      setFieldState: fakeSetFieldState(iri => entries[iri]),
    },
  }
  const show = vi.fn()
  const focus = vi.fn()
  unregister = registerBarFields($cwa as unknown as Cwa, { iri: () => current, fields: () => fields, show, focus })
  const claim = (error: CwaErrorEvent) => unclaimedViolations($cwa as unknown as Cwa, error)
  return { $cwa, entries, show, focus, claim }
}

let timestamp = 0

function refused(violations: CwaViolationError[], event: CwaErrorEvent['event'] = { endpoint: DRAFT, data: { publishedAt: 'now' } }): CwaErrorEvent {
  return reactive({ type: ErrorType.VALIDATION, statusCode: 422, detail: '', violations, timestamp: ++timestamp, event }) as CwaErrorEvent
}

const fileViolation = { property: 'file', message: MISSING_FILE }
const creditViolation = { property: 'credit', message: 'This value is too long.' }

afterEach(() => {
  unregister?.()
})

describe('a refused write of the selected resource puts its violations on the bar\'s fields (#461)', () => {
  test('a publish refused for the file and for a property no tab shows puts the error on the file field, shows its tab, and leaves only the other for the toast', async () => {
    const { entries, show, claim } = setup()

    expect(claim(refused([fileViolation, creditViolation]))).toEqual([creditViolation])

    await vi.waitFor(() => expect(entries[DRAFT]!.fieldStates?.file).toStrictEqual({
      status: 'error',
      waiting: false,
      slow: false,
      error: { kind: 'violation', status: 422, message: MISSING_FILE },
    }))
    expect(entries[DRAFT]!.fieldStates?.credit).toBeUndefined()
    expect(show).toHaveBeenCalledExactlyOnceWith('file')
  })

  test('when every violation is on a field, nothing is left for the toast', () => {
    const { claim } = setup()

    expect(claim(refused([fileViolation]))).toEqual([])
  })

  test('the tab shown is the one holding the first field in tab order, and a nested path is its root field\'s', async () => {
    const { entries, show, claim } = setup()

    claim(refused([{ property: 'file.mimeType', message: 'Not an image.' }, { property: 'alt', message: 'Describe the image.' }]))

    expect(show).toHaveBeenCalledExactlyOnceWith('alt')
    await vi.waitFor(() => expect(entries[DRAFT]!.fieldStates?.file?.error?.message).toBe('Not an image.'))
  })

  test('a write to the live version of the selected draft counts as the selected resource, and its fields are the draft\'s', async () => {
    const { entries, claim } = setup()

    expect(claim(refused([fileViolation], { endpoint: `${LIVE}?published=true`, data: { publishedAt: 'now' } }))).toEqual([])
    await vi.waitFor(() => expect(entries[DRAFT]!.fieldStates?.file?.status).toBe('error'))
  })

  test('a refusal for another resource, a field model\'s own save, an error that is not a 422, or a closed bar is left to the toast as before', async () => {
    const { entries, show, claim } = setup()
    const forOther = refused([fileViolation], { endpoint: OTHER, data: { title: '' } })
    const fromModel = refused([fileViolation], { endpoint: DRAFT, data: { file: null }, onRequest: () => {} })
    const notValidation = { ...refused([fileViolation]), statusCode: 400 } as CwaErrorEvent

    expect(claim(forOther)).toEqual([fileViolation])
    expect(claim(fromModel)).toEqual([fileViolation])
    expect(claim(notValidation)).toEqual([fileViolation])
    unregister?.()
    expect(claim(refused([fileViolation]))).toEqual([fileViolation])

    await Promise.resolve()
    expect(entries[DRAFT]!.fieldStates).toBeUndefined()
    expect(show).not.toHaveBeenCalled()
  })

  test('a refused Add of the component being added puts its violations on its fields', async () => {
    const { entries, claim } = setup(NEW_RESOURCE_IRI)

    expect(claim(refused([fileViolation], { endpoint: '/component/images', data: { publishedAt: 'now' } }))).toEqual([])
    await vi.waitFor(() => expect(entries[NEW_RESOURCE_IRI]!.fieldStates?.file?.status).toBe('error'))
  })

  test('each error is claimed once, so the toast\'s later renders neither switch tab again nor rewrite the field', () => {
    const { show, claim } = setup()
    const error = refused([fileViolation, creditViolation])

    claim(error)
    expect(claim(error)).toEqual([creditViolation])

    expect(show).toHaveBeenCalledOnce()
  })

  test('a later successful write of the resource clears the errors the refusal put on its fields', async () => {
    const { $cwa, entries, claim } = setup()
    claim(refused([fileViolation]))
    await vi.waitFor(() => expect(entries[DRAFT]!.fieldStates?.file?.status).toBe('error'))

    expect($cwa.resourcesManager.onWriteSaved).toHaveBeenCalledOnce()
    $cwa.resourcesManager.onWriteSaved.mock.calls[0]![0]({ endpoint: LIVE, data: { publishedAt: 'now' } })

    await vi.waitFor(() => expect(entries[DRAFT]!.fieldStates?.file).toBeUndefined())
  })

  test('the clearing is registered once however many refusals are claimed', () => {
    const { $cwa, claim } = setup()
    claim(refused([fileViolation]))
    claim(refused([fileViolation]))

    expect($cwa.resourcesManager.onWriteSaved).toHaveBeenCalledOnce()
  })
})

describe('going to the first of some fields in the bar', () => {
  afterEach(() => {
    unregister?.()
  })

  test('focuses the first of them in the bar\'s tab order, not the order given', () => {
    const { $cwa, focus } = setup(DRAFT, ['alt', 'caption', 'file'])

    focusFirstField($cwa as unknown as Cwa, ['file', 'caption'])

    expect(focus).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledWith('caption')
  })

  test('does nothing for fields the bar does not hold, or with no bar', () => {
    const { $cwa, focus } = setup(DRAFT, ['alt'])
    focusFirstField($cwa as unknown as Cwa, ['caption'])
    expect(focus).not.toHaveBeenCalled()

    unregister?.()
    expect(() => focusFirstField($cwa as unknown as Cwa, ['alt'])).not.toThrow()
    expect(focus).not.toHaveBeenCalled()
  })
})
