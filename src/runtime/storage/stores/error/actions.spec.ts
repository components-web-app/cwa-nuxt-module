import { afterEach, describe, expect, test, vi } from 'vitest'
import { createFetchError } from 'ofetch'
import state, { ErrorType } from './state'
import actions from './actions'

describe('Errors -> error', () => {
  const errorsState = state()
  const errorsActions = actions(errorsState)

  afterEach(() => {
    errorsActions.clear()
  })

  test('no errors', () => {
    expect(errorsState.allIds).toHaveLength(0)
  })

  test('add error in the state', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'GET' },
      response: { status: 409, statusText: 'Teapot', _data: { '@type': 'Error', 'description': 'Hello darkness my old friend' } },
    }))

    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.detail).toEqual('Hello darkness my old friend')
    expect(err.statusCode).toEqual(409)
    expect(err.type).toEqual(ErrorType.SERVER)
  })

  test('remove error by endpoint', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'GET' },
      response: { status: 409, statusText: 'Teapot', _data: { '@type': 'Error', 'description': 'Hello darkness my old friend' } },
    }))
    expect(errorsState.allEndpoints.has('/bar')).toBeTruthy()
    errorsActions.removeByEndpoint('/bar')
    expect(errorsState.allIds).toHaveLength(0)
    expect(errorsState.allEndpoints.has('/bar')).toBeFalsy()
  })

  test('remove error by id', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'GET' },
      response: { status: 409, statusText: 'Teapot', _data: { '@type': 'Error', 'description': 'Hello darkness my old friend' } },
    }))
    const id = errorsState.allIds[0]
    errorsActions.removeById(id)
    expect(errorsState.byId[id]).toBeUndefined()
    expect(errorsState.allIds).toHaveLength(0)
    expect(errorsState.allEndpoints.has('/bar')).toBeFalsy()
  })

  test('removing an older error by id keeps the newer error its endpoint now maps to', () => {
    vi.useFakeTimers({ now: 1000 })
    const failure = () => createFetchError({
      options: { method: 'GET' },
      response: { status: 409, statusText: 'Teapot', _data: { '@type': 'Error', 'description': 'Conflict' } },
    })
    errorsActions.error({ endpoint: '/bar', data: {} }, failure())
    vi.setSystemTime(2000)
    errorsActions.error({ endpoint: '/bar', data: {} }, failure())
    vi.useRealTimers()

    errorsActions.removeById(1000)
    expect(errorsState.allEndpoints.get('/bar')).toBe(2000)
    errorsActions.removeById(2000)
    expect(errorsState.allEndpoints.has('/bar')).toBe(false)
  })

  test('add javascript error in the state', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      error: new TypeError('Network issue'),
      options: {},
      response: {},
    }))

    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.NETWORK)
    expect(err.detail).toEqual('Network issue')
  })

  test('non-json error', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: {},
      response: { _data: '<html>', statusCode: 502 },
    }))

    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.SERVER)
    expect(err.detail).toEqual('<html>')
  })

  test('legacy hydra format — description field still works', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'PATCH' },
      response: {
        status: 422,
        statusText: 'Unprocessable Entity',
        _data: {
          '@type': 'ConstraintViolationList',
          'description': 'name: This value should not be blank.',
          'violations': [{ propertyPath: 'name', message: 'This value should not be blank.' }],
        },
      },
    }))
    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.VALIDATION)
    expect(err.detail).toEqual('name: This value should not be blank.')
    expect(err.violations).toEqual([{ property: 'name', message: 'This value should not be blank.' }])
  })

  test('API Platform 4 validation error (@type ConstraintViolation) is classified as validation', () => {
    errorsActions.error({ endpoint: '/_/routes', data: {} }, createFetchError({
      options: { method: 'POST' },
      response: {
        status: 422,
        statusText: 'Unprocessable Entity',
        _data: {
          '@context': '/_api/contexts/ConstraintViolation',
          '@id': '/_api/validation_errors/23bd9dbf-6b9b-41cd-a99e-4844bcf3077f',
          '@type': 'ConstraintViolation',
          'status': 422,
          'type': '/validation_errors/23bd9dbf-6b9b-41cd-a99e-4844bcf3077f',
          'title': 'An error occurred',
          'detail': 'path: This path is already in use.',
          'description': 'path: This path is already in use.',
          'violations': [{ propertyPath: 'path', message: 'This path is already in use.' }],
        },
      },
    }))
    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.VALIDATION)
    expect(err.statusCode).toEqual(422)
    expect(err.violations).toEqual([{ property: 'path', message: 'This path is already in use.' }])
  })

  test('problem+json — detail field preferred over description', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'PATCH' },
      response: {
        status: 422,
        statusText: 'Unprocessable Entity',
        _data: {
          '@type': 'ConstraintViolationList',
          'detail': 'name: This value should not be blank.',
          'violations': [{ propertyPath: 'name', message: 'This value should not be blank.' }],
        },
      },
    }))
    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.VALIDATION)
    expect(err.detail).toEqual('name: This value should not be blank.')
    expect(err.violations).toEqual([{ property: 'name', message: 'This value should not be blank.' }])
  })

  test('problem+json — type as URL with no @type, violations extracted', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'PATCH' },
      response: {
        status: 422,
        statusText: 'Unprocessable Entity',
        _data: {
          type: 'https://symfony.com/errors/ConstraintViolationList',
          title: 'An error occurred',
          detail: 'name: This value should not be blank.',
          violations: [{ propertyPath: 'name', message: 'This value should not be blank.' }],
        },
      },
    }))
    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.VALIDATION)
    expect(err.detail).toEqual('name: This value should not be blank.')
    expect(err.violations).toEqual([{ property: 'name', message: 'This value should not be blank.' }])
  })

  test('a violation keeps its code, so a refusal can be told apart from another at the same field (api-components-bundle#707)', () => {
    errorsActions.error({ endpoint: '/_/component_positions', data: {} }, createFetchError({
      options: { method: 'POST' },
      response: {
        status: 422,
        statusText: 'Unprocessable Entity',
        _data: {
          type: '/validation_errors/5c2e9a7d-3f1b-4e86-a0d4-8b7c6e1f2a93',
          detail: 'component: The item "/component/gone" does not exist.',
          violations: [
            { propertyPath: 'component', message: 'The item "/component/gone" does not exist.', code: '5c2e9a7d-3f1b-4e86-a0d4-8b7c6e1f2a93' },
            { propertyPath: 'component', message: 'Not allowed here.', code: null },
          ],
        },
      },
    }))
    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.violations).toStrictEqual([
      { property: 'component', message: 'The item "/component/gone" does not exist.', code: '5c2e9a7d-3f1b-4e86-a0d4-8b7c6e1f2a93' },
      { property: 'component', message: 'Not allowed here.', code: null },
    ])
  })

  test('problem+json — server error with type URL', () => {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'GET' },
      response: {
        status: 500,
        statusText: 'Internal Server Error',
        _data: {
          type: 'https://tools.ietf.org/html/rfc2616#section-10',
          title: 'An error occurred',
          detail: 'Something went wrong.',
        },
      },
    }))
    const err = errorsState.byId[errorsState.allIds[0]]
    expect(err.type).toEqual(ErrorType.UNKNOWN)
    expect(err.detail).toEqual('Something went wrong.')
    expect(err.statusCode).toEqual(500)
  })
})

describe('Errors -> a write refused to someone who cannot publish (#634)', () => {
  const errorsState = state()
  const errorsActions = actions(errorsState)

  afterEach(() => {
    errorsActions.clear()
  })

  function refuse(reason: string) {
    errorsActions.error({ endpoint: '/bar', data: {} }, createFetchError({
      options: { method: 'PATCH' },
      response: { status: 403, statusText: 'Forbidden', _data: { title: 'Forbidden', status: 403, detail: 'Raw bundle detail', reason } },
    }))
    return errorsState.byId[errorsState.allIds[0]]
  }

  test.each([
    ['publish_permission_live_change', 'This would change the live site straight away. Someone who can publish needs to do this.'],
    ['publish_permission_publish', 'This would publish or schedule it. Someone who can publish needs to do this.'],
    ['publish_permission_published_version', 'This would change the published version. Someone who can publish needs to do this.'],
    ['publish_permission_delete', 'This is published or scheduled. Someone who can publish needs to delete it.'],
    ['publish_permission_new_draft_only', 'Only a new draft can be added here. Someone who can publish needs to do this.'],
    ['publish_permission_empty_group', 'A new group has to start empty. Someone who can publish needs to do this.'],
    ['publish_permission_other_position', 'This position already holds another component. Someone who can publish needs to do this.'],
    ['publish_permission_other_group', 'This component group belongs to something else. Someone who can publish needs to do this.'],
    ['publish_permission_scheduled', 'This is scheduled to be published. Someone who can publish needs to do this.'],
  ])('%s says so in plain words, never the raw detail', (reason, detail) => {
    const err = refuse(reason)

    expect(err.detail).toBe(detail)
    expect(err.statusCode).toBe(403)
  })

  test('any other 403 keeps the API\'s detail', () => {
    expect(refuse('something_else').detail).toBe('Raw bundle detail')
  })
})
