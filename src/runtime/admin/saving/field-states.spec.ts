import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { edited, failed, failedSaves, forgetFailedSave, held, holdsFailedSave, cleared, invalid, onFailedSavesChange, retryWrite, settled, skipped, started, succeeded, trackFailedSave, unqueued, violationField, writeRefused, writeSaved } from './field-states'
import type { FailedSave } from './field-states'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import { CwaServices } from '#cwa/cwa-services'
import type Cwa from '#cwa/cwa'
import { httpError } from '../../../../test/utils/http-error'

let owner: Cwa
let store: ReturnType<ResourcesStore['useStore']>
let resources = 0

beforeEach(() => {
  setActivePinia(createPinia())
  store = new ResourcesStore('cwa').useStore()
  owner = {
    services: new CwaServices(),
    resources: { getResource: (iri: string) => computed(() => store.getResource(iri)) },
    resourcesManager: { setFieldState: (iri: string, field: string, state: never) => store.setFieldState({ iri, field, state }) },
  } as unknown as Cwa
})

function entry(iri = `/component/titles/${++resources}`): string {
  store.saveResource({ resource: { '@id': iri, '@type': 'Title' } })
  return iri
}

function statesOf(iri: string) {
  return store.current.byId[iri]?.fieldStates
}

describe('field states (#458)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('nothing is written until a field changes, and the key appears on the first write', () => {
    const title = entry()
    expect(statesOf(title)).toBeUndefined()

    edited(owner, title, 'title')

    expect(statesOf(title)).toStrictEqual({ title: { status: 'pending', waiting: true, slow: false } })
  })

  test('a save goes pending, saving, then saved with the time it landed', () => {
    const title = entry()
    edited(owner, title, 'title')
    unqueued(owner, title, 'title')
    started(owner, title, ['title'])
    expect(statesOf(title)?.title).toStrictEqual({ status: 'saving', waiting: false, slow: false })

    succeeded(owner, title, ['title'])

    expect(statesOf(title)?.title).toStrictEqual({ status: 'saved', waiting: false, slow: false, savedAt: 1_000_000 })
  })

  test('the status stays saving for the whole episode while a follow-up is waiting, and becomes saved when nothing is left to send', () => {
    const title = entry()
    started(owner, title, ['title'])
    edited(owner, title, 'title')

    succeeded(owner, title, ['title'])
    expect(statesOf(title)?.title?.status).toBe('saving')
    expect(statesOf(title)?.title?.waiting).toBe(true)

    skipped(owner, title, 'title')
    expect(statesOf(title)?.title).toMatchObject({ status: 'saved', waiting: false })
  })

  test('a change typed back to the stored value before it is sent leaves no state', () => {
    const title = entry()
    edited(owner, title, 'title')

    skipped(owner, title, 'title')

    expect(statesOf(title)?.title).toBeUndefined()
  })

  test('one field\'s success never clears another field\'s error', () => {
    const page = entry()
    started(owner, page, ['title'])
    failed(owner, page, ['title'], httpError(500, { detail: 'Boom' }))
    started(owner, page, ['reference'])

    succeeded(owner, page, ['reference'])

    expect(statesOf(page)?.title).toMatchObject({ status: 'error', error: { kind: 'server', status: 500, message: 'Boom' } })
    expect(statesOf(page)?.reference?.status).toBe('saved')
  })

  test('a 422 gives each field sent its own violation, and the request\'s detail to a field sent without one', () => {
    const page = entry()
    started(owner, page, ['title', 'reference'])

    failed(owner, page, ['title', 'reference'], httpError(422, {
      detail: 'title: Add a title.',
      violations: [{ propertyPath: 'title', message: 'Add a title.' }],
    }))

    expect(statesOf(page)?.title?.error).toStrictEqual({ kind: 'violation', status: 422, message: 'Add a title.' })
    expect(statesOf(page)?.reference?.error).toStrictEqual({ kind: 'violation', status: 422, message: 'title: Add a title.' })
  })

  test('a violation on a nested property belongs to its root field', () => {
    const page = entry()
    started(owner, page, ['address'])

    failed(owner, page, ['address'], httpError(422, { detail: 'x', violations: [{ propertyPath: 'address.city', message: 'Add a city.' }] }))

    expect(statesOf(page)?.address?.error?.message).toBe('Add a city.')
  })

  test('a file over the server\'s limit says so, instead of showing the request', () => {
    const title = entry()
    started(owner, title, ['file'])
    failed(owner, title, ['file'], { statusCode: 413, message: '[POST] "https://api.test/files/1/upload": 413 Payload Too Large' })

    expect(statesOf(title)?.file?.error).toEqual({ kind: 'server', status: 413, message: 'The file is larger than the server accepts.' })
  })

  test('a request that never reached the server is a network error', () => {
    const title = entry()
    started(owner, title, ['title'])

    failed(owner, title, ['title'], httpError(undefined))

    expect(statesOf(title)?.title?.error).toMatchObject({ kind: 'network' })
    expect(statesOf(title)?.title?.error?.status).toBeUndefined()
  })

  test('a 412 for a field no editor holds a conflict for is an error, never a conflict, whatever the body holds', () => {
    const title = entry()
    started(owner, title, ['title'])

    failed(owner, title, ['title'], httpError(412, { '@id': '/component/titles/1', 'title': 'theirs' }))

    expect(statesOf(title)?.title).toStrictEqual({
      status: 'error',
      waiting: false,
      slow: false,
      error: { kind: 'precondition', status: 412, message: 'Someone else saved this first, so your change was not saved.' },
    })
  })

  test('a 412 settling after the editor already took Keep mine and resent leaves no conflict once the resend lands', () => {
    const title = entry()
    started(owner, title, ['title'])
    held(owner, title, 'title', { user: { id: '/_/users/2', name: 'Mia' }, value: 'theirs' })
    held(owner, title, 'title', undefined)
    started(owner, title, ['title'])

    failed(owner, title, ['title'], httpError(412, { '@id': '/component/titles/1', 'title': 'theirs' }))
    succeeded(owner, title, ['title'])

    expect(statesOf(title)?.title).toMatchObject({ status: 'saved' })
    expect(statesOf(title)?.title?.held).toBeUndefined()
  })

  test('a held conflict is kept by a 412 as plain data', () => {
    const title = entry()
    started(owner, title, ['title'])
    held(owner, title, 'title', { value: 'theirs' })

    failed(owner, title, ['title'], httpError(412, { '@id': '/component/titles/1', 'title': 'other' }))

    expect(statesOf(title)?.title).toMatchObject({ status: 'conflict', held: { value: 'theirs' }, error: { kind: 'precondition' } })
    expect(JSON.parse(JSON.stringify(statesOf(title)))).toStrictEqual(statesOf(title))
  })

  test('a 412 keeps the conflict the editor already raised with its peer, and goes to the draft the server answered with', () => {
    const live = entry()
    const draft = entry()
    started(owner, live, ['title'])
    held(owner, draft, 'title', { user: { id: '/_/users/2', name: 'Mia' }, value: 'theirs' })

    failed(owner, live, ['title'], httpError(412, { '@id': '/component/titles/draft', 'title': 'theirs' }), draft)

    expect(statesOf(live)?.title).toBeUndefined()
    expect(statesOf(draft)?.title).toMatchObject({ status: 'conflict', held: { user: { id: '/_/users/2', name: 'Mia' }, value: 'theirs' }, error: { kind: 'precondition' } })
  })

  test('a save creating a draft moves the field\'s state to the draft', () => {
    const live = entry()
    const draft = entry()
    started(owner, live, ['title'])
    edited(owner, live, 'title')

    succeeded(owner, live, ['title'], draft)

    expect(statesOf(live)?.title).toBeUndefined()
    expect(statesOf(draft)?.title).toMatchObject({ status: 'saving', waiting: true })
  })

  test('a settled request goes to the resource the server answered with: the response, or the body of a 412, never another error\'s body', () => {
    const sent = entry()
    const draft = entry('/component/titles/draft')

    started(owner, sent, ['title'])
    settled(owner, sent, ['title'], { '@id': '/component/titles/draft', '@type': 'Title' }, undefined)
    expect(statesOf(draft)?.title?.status).toBe('saved')

    started(owner, sent, ['subtitle'])
    settled(owner, sent, ['subtitle'], undefined, httpError(412, { '@id': '/component/titles/draft', 'subtitle': 'theirs' }))
    expect(statesOf(draft)?.subtitle?.error?.kind).toBe('precondition')
    expect(statesOf(sent)?.subtitle).toBeUndefined()

    started(owner, sent, ['reference'])
    settled(owner, sent, ['reference'], undefined, httpError(422, { '@id': '/component/titles/draft', 'detail': 'Bad' }))
    expect(statesOf(sent)?.reference?.status).toBe('error')
    expect(statesOf(draft)?.reference).toBeUndefined()
  })

  test('a settled request answered with a resource the store does not hold stays on the resource it was sent to', () => {
    const sent = entry()
    started(owner, sent, ['title'])

    settled(owner, sent, ['title'], { '@id': '/component/titles/unknown', '@type': 'Title' }, undefined)

    expect(statesOf(sent)?.title?.status).toBe('saved')
    expect(store.current.byId['/component/titles/unknown']).toBeUndefined()
  })

  test('requests in flight are counted per Cwa instance, so another instance\'s request never keeps this one saving', () => {
    const title = entry()
    const other = { ...owner, services: new CwaServices() } as Cwa
    started(owner, title, ['title'])
    started(other, title, ['title'])

    succeeded(owner, title, ['title'])

    expect(statesOf(title)?.title?.status).toBe('saved')
  })

  test('a request in flight for more than a second is slow, until nothing is in flight', () => {
    const title = entry()
    started(owner, title, ['title'])
    vi.advanceTimersByTime(999)
    expect(statesOf(title)?.title?.slow).toBe(false)
    vi.advanceTimersByTime(1)
    expect(statesOf(title)?.title?.slow).toBe(true)

    succeeded(owner, title, ['title'])

    expect(statesOf(title)?.title?.slow).toBe(false)
  })

  test('a request that settles before a second is never slow', () => {
    const title = entry()
    started(owner, title, ['title'])
    succeeded(owner, title, ['title'])
    vi.advanceTimersByTime(5000)

    expect(statesOf(title)?.title?.slow).toBe(false)
  })

  test('a later request is slow a second after it started, not after an earlier one did', () => {
    const title = entry()
    started(owner, title, ['title'])
    vi.advanceTimersByTime(500)
    succeeded(owner, title, ['title'])
    vi.advanceTimersByTime(100)
    started(owner, title, ['title'])

    vi.advanceTimersByTime(999)
    expect(statesOf(title)?.title?.slow).toBe(false)
    vi.advanceTimersByTime(1)
    expect(statesOf(title)?.title?.slow).toBe(true)
  })

  test('a second request for the field keeps it saving until both have settled', () => {
    const title = entry()
    started(owner, title, ['title'])
    started(owner, title, ['title'])

    succeeded(owner, title, ['title'])
    expect(statesOf(title)?.title?.status).toBe('saving')

    succeeded(owner, title, ['title'])
    expect(statesOf(title)?.title?.status).toBe('saved')
  })

  test('sending clears an earlier error and held conflict, and typing clears an error but keeps a conflict', () => {
    const title = entry()
    started(owner, title, ['title'])
    failed(owner, title, ['title'], httpError(500, { detail: 'Boom' }))
    edited(owner, title, 'title')
    expect(statesOf(title)?.title).toStrictEqual({ status: 'pending', waiting: true, slow: false })

    held(owner, title, 'title', { value: 'theirs' })
    edited(owner, title, 'title')
    expect(statesOf(title)?.title?.status).toBe('conflict')

    started(owner, title, ['title'])
    expect(statesOf(title)?.title).toStrictEqual({ status: 'saving', waiting: true, slow: false })
  })

  test('a conflict raised while a save is in flight survives that save', () => {
    const title = entry()
    started(owner, title, ['title'])
    held(owner, title, 'title', { value: 'theirs' })

    succeeded(owner, title, ['title'])

    expect(statesOf(title)?.title).toMatchObject({ status: 'conflict', held: { value: 'theirs' } })
  })

  test('clearing a conflict goes back to saving, pending or no state', () => {
    const title = entry()
    held(owner, title, 'title', { value: 'theirs' })
    held(owner, title, 'title', undefined)
    expect(statesOf(title)?.title).toBeUndefined()

    edited(owner, title, 'title')
    held(owner, title, 'title', { value: 'theirs' })
    held(owner, title, 'title', undefined)
    expect(statesOf(title)?.title?.status).toBe('pending')

    started(owner, title, ['title'])
    held(owner, title, 'title', { value: 'theirs' })
    held(owner, title, 'title', undefined)
    expect(statesOf(title)?.title?.status).toBe('saving')
  })

  test('a waiting change dropped once its conflict is cleared, as Use theirs does, leaves no state', () => {
    const title = entry()
    held(owner, title, 'title', { value: 'theirs' })
    edited(owner, title, 'title')
    held(owner, title, 'title', undefined)

    unqueued(owner, title, 'title')

    expect(statesOf(title)?.title).toBeUndefined()
  })

  test('a change taken off the queue while a request for the field is in flight stays saving', () => {
    const title = entry()
    started(owner, title, ['title'])
    edited(owner, title, 'title')

    unqueued(owner, title, 'title')

    expect(statesOf(title)?.title).toStrictEqual({ status: 'saving', waiting: false, slow: false })
  })

  test('reset clears the field\'s state', () => {
    const title = entry()
    started(owner, title, ['title'])
    failed(owner, title, ['title'], httpError(500, { detail: 'Boom' }))

    cleared(owner, title, 'title')

    expect(statesOf(title)?.title).toBeUndefined()
  })

  test('a resource no longer in the store is ignored', () => {
    expect(() => {
      edited(owner, undefined, 'title')
      started(owner, undefined, ['title'])
      succeeded(owner, undefined, ['title'])
      failed(owner, undefined, ['title'], httpError(500))
      held(owner, undefined, 'title', { value: 1 })
      skipped(owner, undefined, 'title')
      cleared(owner, undefined, 'title')
      unqueued(owner, undefined, 'title')
    }).not.toThrow()
  })
})

describe('a value the field refuses to send shows as an error on that field', () => {
  test('an invalid value is an error the bar, tab badges and outline count, with the field\'s own message', () => {
    const link = entry()
    edited(owner, link, 'rawPath')

    invalid(owner, link, 'rawPath', 'Use a full address')

    expect(statesOf(link)?.rawPath).toStrictEqual({ status: 'error', waiting: false, slow: false, error: { kind: 'invalid', message: 'Use a full address' } })
  })

  test('clearing it removes only an invalid error, never a failed save', () => {
    const link = entry()
    invalid(owner, link, 'rawPath', 'Use a full address')
    invalid(owner, link, 'rawPath', undefined)
    expect(statesOf(link)?.rawPath).toBeUndefined()

    started(owner, link, ['rawPath'])
    failed(owner, link, ['rawPath'], httpError(500, { detail: 'Server down' }))
    invalid(owner, link, 'rawPath', undefined)
    expect(statesOf(link)?.rawPath?.error).toStrictEqual({ kind: 'server', status: 500, message: 'Server down' })
  })

  test('typing again turns it back into a waiting change', () => {
    const link = entry()
    invalid(owner, link, 'rawPath', 'Use a full address')

    edited(owner, link, 'rawPath')

    expect(statesOf(link)?.rawPath).toStrictEqual({ status: 'pending', waiting: true, slow: false })
  })
})

describe('failed saves kept for a toast once the bar no longer shows the field (#461)', () => {
  function save(): FailedSave {
    return { iri: '/component/titles/1', field: 'title', label: () => 'Title', retry: vi.fn(), reset: vi.fn() }
  }

  test('a newer failure of the same field replaces the older, and forgetting the older keeps the newer', () => {
    const owner = { services: new CwaServices() }
    const listener = vi.fn()
    onFailedSavesChange(owner, listener)
    const older = save()
    const newer = save()

    trackFailedSave(owner, older)
    trackFailedSave(owner, newer)
    forgetFailedSave(owner, older)

    expect([...failedSaves(owner).values()]).toEqual([newer])
    expect(listener).toHaveBeenCalledTimes(2)
    forgetFailedSave(owner, newer)
    expect(failedSaves(owner).size).toBe(0)
    expect(listener).toHaveBeenCalledTimes(3)
  })
})

describe('a whole-resource write refused for a field shows on that field as a failed save does (#461)', () => {
  const refusal = (message: string) => ({ status: 'error', waiting: false, slow: false, error: { kind: 'violation', status: 422, message } })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('a violation names the field it answers for, or a field it is nested in, never one that only starts the same', () => {
    expect(violationField('file', ['alt', 'file'])).toBe('file')
    expect(violationField('file.mimeType', ['alt', 'file'])).toBe('file')
    expect(violationField('links[0]', ['links'])).toBe('links')
    expect(violationField('filename', ['file'])).toBeUndefined()
    expect(violationField('', ['file'])).toBeUndefined()
  })

  test('each field the write was refused for is in error, and a second refusal replaces the first, clearing a field it no longer names', () => {
    const image = entry()
    writeRefused(owner, image, { file: 'Upload a file.', alt: 'Describe it.' }, 422)
    expect(statesOf(image)).toStrictEqual({ file: refusal('Upload a file.'), alt: refusal('Describe it.') })

    writeRefused(owner, image, { file: 'Still no file.' }, 422)

    expect(statesOf(image)).toStrictEqual({ file: refusal('Still no file.') })
  })

  test('a later save of the whole resource clears the refusal\'s errors, but not a field whose state an edit has written since', () => {
    const image = entry()
    writeRefused(owner, image, { file: 'Upload a file.', alt: 'Describe it.' }, 422)
    edited(owner, image, 'alt')

    writeSaved(owner, image)

    expect(statesOf(image)).toStrictEqual({ alt: { status: 'pending', waiting: true, slow: false } })
  })

  test('editing a refused field and saving it clears its error as it clears a failed save\'s', () => {
    const image = entry()
    writeRefused(owner, image, { alt: 'Describe it.' }, 422)

    edited(owner, image, 'alt')
    unqueued(owner, image, 'alt')
    started(owner, image, ['alt'])
    succeeded(owner, image, ['alt'])

    expect(statesOf(image)?.alt).toStrictEqual({ status: 'saved', waiting: false, slow: false, savedAt: 1_000_000 })
  })

  test('a refused field holding a conflict stays a conflict, with the refusal as its error', () => {
    const image = entry()
    held(owner, image, 'alt', { value: 'Theirs' })

    writeRefused(owner, image, { alt: 'Describe it.' }, 422)

    expect(statesOf(image)?.alt).toMatchObject({ status: 'conflict', held: { value: 'Theirs' }, error: { message: 'Describe it.' } })
  })

  test('Retry on a refused field runs the refused write again, and does nothing once the field has moved on', () => {
    const image = entry()
    const retry = vi.fn()
    writeRefused(owner, image, { file: 'Upload a file.', alt: 'Describe it.' }, 422, retry)

    expect(retryWrite(owner, image, 'file')).toBe(true)
    expect(retry).toHaveBeenCalledOnce()

    cleared(owner, image, 'alt')
    expect(retryWrite(owner, image, 'alt')).toBe(false)
    expect(retryWrite(owner, image, 'title')).toBe(false)
    writeSaved(owner, image)
    expect(retryWrite(owner, image, 'file')).toBe(false)
    expect(retry).toHaveBeenCalledOnce()
  })
})

describe('a failed save or a conflict on a field stops a publish, but a refused publish\'s own errors never stop it being sent again', () => {
  test('a field whose save failed, or that holds a conflict, holds a failed save', () => {
    const page = entry()
    edited(owner, page, 'title')
    unqueued(owner, page, 'title')
    started(owner, page, ['title'])
    failed(owner, page, ['title'], httpError(500, { detail: 'Boom' }))
    expect(holdsFailedSave(owner, page, statesOf(page)!)).toBe(true)

    const other = entry()
    held(owner, other, 'title', { value: 'Theirs' })
    expect(holdsFailedSave(owner, other, statesOf(other)!)).toBe(true)
  })

  test('a field in error only because a whole-resource write was refused does not, until it is edited', () => {
    const image = entry()
    writeRefused(owner, image, { publishedAt: 'Choose a later time.' }, 422)
    expect(holdsFailedSave(owner, image, statesOf(image)!)).toBe(false)

    edited(owner, image, 'publishedAt')
    unqueued(owner, image, 'publishedAt')
    started(owner, image, ['publishedAt'])
    failed(owner, image, ['publishedAt'], httpError(500, { detail: 'Boom' }))
    expect(holdsFailedSave(owner, image, statesOf(image)!)).toBe(true)
  })

  test('a refused field that also holds a conflict holds a failed save', () => {
    const image = entry()
    held(owner, image, 'alt', { value: 'Theirs' })
    writeRefused(owner, image, { alt: 'Describe it.' }, 422)
    expect(holdsFailedSave(owner, image, statesOf(image)!)).toBe(true)
  })
})
