import { describe, expect, test, vi } from 'vitest'
import type Cwa from '#cwa/cwa'
import { writeOwnUser } from './own-user-write'

function fail(statusCode?: number, data?: unknown) {
  return Object.assign(new Error('failed'), { statusCode, data })
}

function cwaWith(answer: { resource?: Record<string, unknown>, error?: unknown }, user: Record<string, unknown> | null = { '@id': '/_api/users/1' }) {
  const updateResource = vi.fn(async (event: { onRequest?: (iri: string, done?: Promise<unknown>) => void }) => {
    event.onRequest?.('/_api/users/1', Promise.resolve(answer))
    return answer.resource
  })
  const $cwa = { auth: { user }, resourcesManager: { updateResource } } as unknown as Cwa
  return { $cwa, updateResource }
}

describe('writing the signed-in user', () => {
  test('sends nothing for someone not signed in', async () => {
    const { $cwa, updateResource } = cwaWith({}, null)
    expect(await writeOwnUser($cwa, { plainPassword: 'new' }, ['plainPassword'])).toEqual({ fieldErrors: {}, failure: 'You\'re not signed in.' })
    expect(updateResource).not.toHaveBeenCalled()
  })

  test('patches their own IRI and answers with the saved user', async () => {
    const saved = { '@id': '/_api/users/1', 'username': 'admin' }
    const { $cwa, updateResource } = cwaWith({ resource: saved })
    expect(await writeOwnUser($cwa, { newEmailAddress: 'new@example.com' }, ['newEmailAddress'])).toEqual({ user: saved, fieldErrors: {} })
    expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ endpoint: '/_api/users/1', data: { newEmailAddress: 'new@example.com' } }))
  })

  test('words its own failures, so the manager stores no error to toast', async () => {
    const { $cwa, updateResource } = cwaWith({ error: fail(500) })
    await writeOwnUser($cwa, { plainPassword: 'new' }, ['plainPassword'])
    expect(updateResource).toHaveBeenCalledWith(expect.objectContaining({ reportErrors: false }))
  })

  test('puts each violation on the field it names, and joins the rest into the failure', async () => {
    const error = fail(422, { violations: [
      { propertyPath: 'oldPassword', message: 'The password is not correct.' },
      { propertyPath: 'oldPassword', message: 'A second message is not shown.' },
      { propertyPath: 'plainPassword', code: 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d', message: 'Breached.' },
      { propertyPath: 'username', message: 'Taken.' },
      { message: 'Not allowed.' },
    ] })
    const { $cwa } = cwaWith({ error })
    expect(await writeOwnUser($cwa, { oldPassword: 'x', plainPassword: 'y' }, ['oldPassword', 'plainPassword'])).toEqual({
      fieldErrors: {
        oldPassword: 'The password is not correct.',
        plainPassword: 'This password has appeared in a data breach. Choose a different one.',
      },
      error,
      failure: 'Taken. Not allowed.',
    })
  })

  test('a 422 whose violations all land on fields has no failure line', async () => {
    const error = fail(422, { violations: [{ propertyPath: 'newEmailAddress', message: 'Not an email.' }] })
    const { $cwa } = cwaWith({ error })
    expect(await writeOwnUser($cwa, { newEmailAddress: 'x' }, ['newEmailAddress'])).toEqual({ fieldErrors: { newEmailAddress: 'Not an email.' }, error, failure: undefined })
  })

  test.each([
    [fail(500), 'The server couldn\'t save it. Nothing changed.'],
    [fail(403, { reason: 'csrf' }), 'The server couldn\'t save it. Nothing changed.'],
    [fail(), 'You\'re offline. Nothing was saved.'],
  ])('any other failure is said in words: %#', async (error, failure) => {
    const { $cwa } = cwaWith({ error })
    expect(await writeOwnUser($cwa, { plainPassword: 'new' }, ['plainPassword'])).toEqual({ fieldErrors: {}, error, failure })
  })
})
