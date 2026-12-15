// @vitest-environment happy-dom
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import type { Mock } from 'vitest'
import type { CwaResourceError } from '../../../errors/cwa-resource-error'
import { createCwaResourceError } from '../../../errors/cwa-resource-error'
import * as ResourceUtils from '../../../resources/resource-utils'
import type { CwaResourcesActionsInterface } from './actions'
import actions from './actions'
import type { CwaResourcesStateInterface } from './state'
import state, { CwaResourceApiStatuses } from './state'
import getters from './getters'
import { ResourcesStore } from './resources-store'
import { createPinia, setActivePinia } from 'pinia'
import * as app from 'nuxt/app'
import { createError } from 'h3'
import { toRaw } from 'vue'
import * as processComposables from '../../../composables/process'

vi.mock('../../../resources/resource-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof ResourceUtils>()
  return {
    ...actual,
    isCwaResourceSame: vi.fn(() => false),
  }
})

const passThroughNuxtApp = { runWithContext: (fn: () => unknown) => fn() } as never

vi.mock('h3', () => {
  return {
    createError: vi.fn(obj => obj),
  }
})

describe('Resources -> deleteResource', () => {
  const resourcesState = state()
  const resourcesGetters = getters(resourcesState)
  const resourcesActions = actions(resourcesState, resourcesGetters)

  test('Deleting a non-extent resource will silently fail', () => {
    resourcesState.current.byId = {
      '/to-delete': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/to-delete',
          '@type': 'MyType',
        },
      },
    }
    resourcesState.current.currentIds = ['/to-delete']
    resourcesState.current.allIds = ['/to-delete']
    resourcesActions.deleteResource({
      resource: '/any-id',
    })
    expect(resourcesState.current.byId['/to-delete']).toStrictEqual({
      apiState: {
        status: undefined,
      },
      data: {
        '@id': '/to-delete',
        '@type': 'MyType',
      },
    })
    expect(resourcesState.current.allIds).toStrictEqual(['/to-delete'])
    expect(resourcesState.current.currentIds).toStrictEqual(['/to-delete'])
  })

  test('A resource can be deleted', () => {
    resourcesState.current.byId = {
      '/to-delete': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/to-delete',
          '@type': 'MyType',
        },
      },
    }
    resourcesState.current.currentIds = ['/to-delete']
    resourcesState.current.allIds = ['/to-delete']
    resourcesActions.deleteResource({
      resource: '/to-delete',
    })
    expect(resourcesState.current.byId).not.toHaveProperty('/to-delete')
    expect(resourcesState.current.allIds).toStrictEqual([])
    expect(resourcesState.current.currentIds).toStrictEqual([])
  })

  test('A component position resource will be cleared from all component groups when deleted', () => {
    resourcesState.current.byId = {
      '/_/component_positions/to-delete': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/_/component_positions/to-delete',
          '@type': 'ComponentPosition',
        },
      },
      '/_/component_groups/group': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/_/component_groups/group',
          'componentPositions': [
            '/_/component_positions/to-delete',
            '/_/component_positions/to-keep',
          ],
        },
      },
    }
    resourcesState.current.currentIds = ['/_/component_positions/to-delete', '/_/component_groups/group']
    resourcesState.current.allIds = ['/_/component_positions/to-delete', '/_/component_groups/group']
    resourcesState.current.componentGroupIds = ['/_/component_groups/group']
    resourcesActions.deleteResource({
      resource: '/_/component_positions/to-delete',
    })
    expect(resourcesState.current.byId).not.toHaveProperty('/_/component_positions/to-delete')
    expect(resourcesState.current.allIds).toStrictEqual(['/_/component_groups/group'])
    expect(resourcesState.current.currentIds).toStrictEqual(['/_/component_groups/group'])
    expect(resourcesState.current.byId['/_/component_groups/group'].data.componentPositions).toStrictEqual(['/_/component_positions/to-keep'])
  })

  test('When deleting a component, the positions it is within should be deleted only when it is not a dynamic position, known by its metadata because visitors are not sent pageDataProperty', () => {
    resourcesState.current.byId = {
      '/component/to-delete': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/component/to-delete',
          '@type': 'Component',
          'componentPositions': [
            '/_/component_positions/static',
            '/_/component_positions/dynamic',
          ],
          '_metadata': {},
        },
      },
      '/_/component_positions/static': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/_/component_positions/static',
          'component': '/component/to-delete',
        },
      },
      '/_/component_positions/dynamic': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/_/component_positions/dynamic',
          'component': '/component/to-delete',
          '_metadata': { isDynamicPosition: true },
        },
      },
    }
    resourcesState.current.currentIds = ['/component/to-delete', '/_/component_positions/static', '/_/component_positions/dynamic']
    resourcesState.current.allIds = ['/component/to-delete', '/_/component_positions/static', '/_/component_positions/dynamic']
    resourcesActions.deleteResource({
      resource: '/component/to-delete',
    })
    expect(resourcesState.current.byId).not.toHaveProperty('/component/to-delete')
    expect(resourcesState.current.byId).not.toHaveProperty('/_/component_positions/static')
    expect(resourcesState.current.allIds).toStrictEqual(['/_/component_positions/dynamic'])
    expect(resourcesState.current.currentIds).toStrictEqual(['/_/component_positions/dynamic'])
    expect(resourcesState.current.byId['/_/component_positions/dynamic'].data.component).toBeUndefined()
  })

  test('Deleting a PAGE_DATA resource silently completes (noop branch)', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const iri = '/page_data/1'
    resourcesState.current.byId[iri] = { apiState: { status: undefined } }
    resourcesState.current.allIds.push(iri)

    resourcesActions.deleteResource({ resource: iri })
    expect(resourcesState.current.byId[iri]).toBeUndefined()
  })

  test('Deleting a COMPONENT_POSITION with noCascade skips group update', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const groupIri = '/_/component_groups/group-1'
    const positionIri = '/_/component_positions/pos-1'
    resourcesState.current.byId[groupIri] = {
      apiState: { status: undefined },
      data: {
        '@id': groupIri,
        '@type': 'ComponentGroup',
        '_metadata': { persisted: true },
        'componentPositions': [positionIri],
      },
    }
    resourcesState.current.byId[positionIri] = { apiState: { status: undefined } }
    resourcesState.current.allIds.push(groupIri, positionIri)

    resourcesActions.deleteResource({ resource: positionIri, noCascade: true })

    expect(resourcesState.current.byId[positionIri]).toBeUndefined()
    expect(resourcesState.current.byId[groupIri].data?.componentPositions).toEqual([positionIri])
  })

  test('Deleting a COMPONENT with noCascade skips position cleanup', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const componentIri = '/component/comp-1'
    const positionIri = '/_/component_positions/pos-1'
    resourcesState.current.byId[componentIri] = {
      apiState: { status: undefined },
      data: {
        '@id': componentIri,
        '@type': 'Component',
        '_metadata': { persisted: true },
        'componentPositions': [positionIri],
      },
    }
    resourcesState.current.byId[positionIri] = {
      apiState: { status: undefined },
      data: {
        '@id': positionIri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: true },
        'component': componentIri,
      },
    }
    resourcesState.current.allIds.push(componentIri, positionIri)

    resourcesActions.deleteResource({ resource: componentIri, noCascade: true })

    expect(resourcesState.current.byId[componentIri]).toBeUndefined()
    expect(resourcesState.current.byId[positionIri]).toBeDefined()
  })

  test('Deleting a draft COMPONENT with noCascade still clears its publishable mapping (#373)', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const liveIri = '/component/live-1'
    const draftIri = '/component/draft-1'
    resourcesState.current.byId[liveIri] = {
      apiState: { status: undefined },
      data: {
        '@id': liveIri,
        '@type': 'Component',
        '_metadata': { persisted: true, publishable: { published: true } },
        'draftResource': draftIri,
      },
    }
    resourcesState.current.byId[draftIri] = {
      apiState: { status: undefined },
      data: {
        '@id': draftIri,
        '@type': 'Component',
        '_metadata': { persisted: true, publishable: { published: false } },
        'publishedResource': liveIri,
      },
    }
    resourcesState.current.allIds.push(liveIri, draftIri)
    resourcesState.current.publishableMapping.push({ publishedIri: liveIri, draftIri })
    expect(resourcesGetters.publishedToDraftIris.value[liveIri]).toBe(draftIri)

    resourcesActions.deleteResource({ resource: draftIri, noCascade: true })

    expect(resourcesState.current.byId[draftIri]).toBeUndefined()
    expect(resourcesGetters.publishedToDraftIris.value[liveIri]).toBeUndefined()
    expect(resourcesGetters.findDraftComponentIri.value(liveIri)).toBeUndefined()
  })

  test('Deleting a COMPONENT with alternative versions updates positions to other version', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const draftIri = '/component/draft-1'
    const publishedIri = '/component/published-1'
    const positionIri = '/_/component_positions/pos-1'

    resourcesState.current.publishableMapping = [{ publishedIri, draftIri }]
    resourcesState.current.byId[draftIri] = {
      apiState: { status: undefined },
      data: {
        '@id': draftIri,
        '@type': 'Component',
        '_metadata': { persisted: true, publishable: { published: false, publishedAt: '2024-01-01' } },
        'componentPositions': [positionIri],
      },
    }
    resourcesState.current.byId[positionIri] = {
      apiState: { status: undefined },
      data: {
        '@id': positionIri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: true },
        'component': draftIri,
      },
    }
    resourcesState.current.allIds.push(draftIri, positionIri)

    resourcesActions.deleteResource({ resource: draftIri })

    expect(resourcesState.current.byId[positionIri]?.data?.component).toBe(publishedIri)
    expect(resourcesState.current.byId[draftIri]).toBeUndefined()
  })
})

describe('Resources -> mergeNewResources', () => {
  const resourcesState = state()
  const resourcesGetters = getters(resourcesState)
  const resourcesActions = actions(resourcesState, resourcesGetters)
  const fetchedAtDate = new Date(2000, 1, 1, 13)
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(fetchedAtDate)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('An empty resource will be deleted on merge', () => {
    resourcesState.new.byId = {
      '/to-delete': {
        resource: {
          '@id': '/to-delete',
        },
        path: 'any',
      },
    }
    resourcesState.current.byId = {
      '/to-delete': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/to-delete',
          '@type': 'MyType',
        },
      },
    }
    resourcesState.new.allIds = ['/to-delete']
    resourcesState.current.allIds = ['/to-delete']
    resourcesState.current.currentIds = ['/to-delete']
    resourcesActions.mergeNewResources()
    expect(resourcesState.current.byId).not.toHaveProperty('/to-delete')
    expect(resourcesState.current.allIds).toStrictEqual([])
    expect(resourcesState.current.currentIds).toStrictEqual([])
  })

  test('Merging a new resource adds to current resources', () => {
    resourcesState.new.byId = {
      '/to-add': {
        resource: {
          '@id': '/to-add',
          'something': 'a value',
        },
        path: 'any',
      },
    }
    resourcesState.current.byId = {
      '/resource': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/resource',
          '@type': 'MyType',
        },
      },
    }
    resourcesState.new.allIds = ['/to-add']
    resourcesState.current.allIds = ['/resource']
    resourcesState.current.currentIds = ['/resource']
    resourcesActions.mergeNewResources()
    expect(resourcesState.current.byId).toHaveProperty('/resource')
    expect(resourcesState.current.byId['/to-add']).toStrictEqual({
      apiState: {
        status: CwaResourceApiStatuses.SUCCESS,
        headers: {
          path: 'any',
        },
        fetchedAt: fetchedAtDate.getTime(),
      },
      data: {
        '@id': '/to-add',
        'something': 'a value',
      },
    })
    expect(resourcesState.current.allIds).toStrictEqual(['/resource', '/to-add'])
    expect(resourcesState.current.currentIds).toStrictEqual(['/resource', '/to-add'])
  })

  test('Merging an existing resource replaces it', () => {
    resourcesState.new.byId = {
      '/resource': {
        resource: {
          '@id': '/resource',
          'something': 'a value',
        },
        path: 'any',
      },
    }
    resourcesState.current.byId = {
      '/resource': {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': '/resource',
          '@type': 'MyType',
        },
      },
    }
    resourcesState.new.allIds = ['/resource']
    resourcesState.current.allIds = ['/resource']
    resourcesState.current.currentIds = ['/resource']

    const date = new Date(2004, 1, 1, 13)
    vi.setSystemTime(date)

    resourcesActions.mergeNewResources()
    expect(resourcesState.current.byId['/resource']).toStrictEqual({
      apiState: {
        status: CwaResourceApiStatuses.SUCCESS,
        headers: {
          path: 'any',
        },
        fetchedAt: date.getTime(),
      },
      data: {
        '@id': '/resource',
        'something': 'a value',
      },
    })
    expect(resourcesState.current.allIds).toStrictEqual(['/resource'])
    expect(resourcesState.current.currentIds).toStrictEqual(['/resource'])

    expect(resourcesState.new).toStrictEqual({
      byId: {},
      allIds: [],
    })
  })
})

describe('Resources -> resetCurrentResources', () => {
  const resourcesState = state()
  const resourcesGetters = getters(resourcesState)
  const resourcesActions = actions(resourcesState, resourcesGetters)
  const fetchedAtDate = new Date(2000, 1, 1, 13)
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(fetchedAtDate)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('We can reset current resources', () => {
    resourcesState.new.byId = {
      id: {},
    }
    resourcesState.new.allIds = ['id']
    resourcesState.current.currentIds = ['current']
    resourcesActions.resetCurrentResources()
    expect(resourcesState.new.byId).toStrictEqual({})
    expect(resourcesState.new.allIds).toStrictEqual([])
    expect(resourcesState.current.currentIds).toStrictEqual([])
  })

  test('We can reset current resources with new current IDs state', () => {
    resourcesState.new.byId = {
      id: {},
    }
    resourcesState.current.byId = {
      id: {
        apiState: {
          status: undefined,
        },
      },
      current: {
        apiState: {
          status: undefined,
        },
      },
    }
    resourcesState.new.allIds = ['id', 'current']
    resourcesState.current.currentIds = ['current']
    resourcesActions.resetCurrentResources(['id'])
    expect(resourcesState.new.byId).toStrictEqual({})
    expect(resourcesState.new.allIds).toStrictEqual([])
    expect(resourcesState.current.currentIds).toStrictEqual(['id'])
  })

  test('When we reset resources with new current IDs, non-errored resources and path reset', () => {
    resourcesState.new.byId = {
      id: {},
    }
    resourcesState.current.byId = {
      errored: {
        apiState: {
          status: CwaResourceApiStatuses.ERROR,
        },
      },
      inProgress: {
        apiState: {
          status: CwaResourceApiStatuses.IN_PROGRESS,
          headers: { path: '1' },
          path: 'inProgress', // match the ID to set it as successful again.
        },
      },
      current: {
        apiState: {
          status: CwaResourceApiStatuses.SUCCESS,
          headers: {},
          responseIri: '/sample-different-response',
          iri: '/user-provided-iri',
        },
      },
    }
    resourcesState.new.allIds = ['errored', 'inProgress']
    resourcesState.current.currentIds = ['current']
    resourcesActions.resetCurrentResources(['errored', 'inProgress'])
    expect(resourcesState.new.byId).toStrictEqual({})
    expect(resourcesState.new.allIds).toStrictEqual([])
    expect(resourcesState.current.currentIds).toStrictEqual(['errored', 'inProgress'])
    expect(resourcesState.current.byId.errored.apiState.status).toBe(CwaResourceApiStatuses.ERROR)
    expect(resourcesState.current.byId.inProgress.apiState).toStrictEqual({
      status: CwaResourceApiStatuses.SUCCESS,
      headers: { path: '1' },
      path: 'inProgress',
      ssr: undefined,
      fetchedAt: fetchedAtDate.getTime(),
      iri: undefined,
      responseIri: undefined,
    })
  })

  test('If we try and reset current ids with a resource id that does not exist, we get an error and resources are not reset', () => {
    resourcesState.new.byId = {
      id: {},
    }
    resourcesState.current.byId = {
      id: {
        apiState: {
          status: undefined,
        },
      },
      current: {
        apiState: {
          status: undefined,
        },
      },
    }
    resourcesState.new.allIds = ['id', 'current']
    resourcesState.current.currentIds = ['current']
    expect(() => {
      resourcesActions.resetCurrentResources(['id', 'something-else'])
    }).toThrowError('Cannot set current resource ID \'something-else\'. It does not exist.')
    expect(resourcesState.new.byId).toStrictEqual({
      id: {},
    })
    expect(resourcesState.new.allIds).toStrictEqual(['id', 'current'])
    expect(resourcesState.current.currentIds).toStrictEqual(['current'])
  })
})

describe('resources action -> setResourceFetchStatus', () => {
  const resourcesState = state()
  const resourcesGetters = getters(resourcesState)
  const resourcesActions = actions(resourcesState, resourcesGetters)

  test('We can set the status on a new resource', () => {
    resourcesActions.setResourceFetchStatus({ iri: 'id', isComplete: false })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.IN_PROGRESS)
    expect(resourcesState.current.allIds).toStrictEqual(['id'])
    expect(resourcesState.current.currentIds).toStrictEqual(['id'])
  })

  test('We can set the status on an existing resource', () => {
    resourcesActions.setResourceFetchStatus({ iri: 'id', isComplete: true, headers: { path: 'my-path' } })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.SUCCESS)
  })

  test('If we set a successful status to in progress, we retain the headers and path data', () => {
    resourcesActions.setResourceFetchStatus({ iri: 'id', isComplete: false, path: '/hello' })
    expect(resourcesState.current.byId.id.apiState).toStrictEqual({
      status: CwaResourceApiStatuses.IN_PROGRESS,
      headers: { path: 'my-path' },
      path: '/hello',
      ssr: false,
    })
  })

  test('We clear existing fetch errors when setting a new status', () => {
    resourcesState.current.byId.id.apiState = {
      status: CwaResourceApiStatuses.ERROR,
      error: {
        statusCode: 101,
        primaryMessage: 'any',
      },
    }
    resourcesActions.setResourceFetchStatus({ iri: 'id', isComplete: true })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.SUCCESS)
    expect(resourcesState.current.byId.id.apiState.error).toBeUndefined()
  })
})

describe('resources action setResourceFetchError', () => {
  let resourcesState: CwaResourcesStateInterface
  let resourcesActions: CwaResourcesActionsInterface

  beforeEach(() => {
    resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    resourcesActions = actions(resourcesState, resourcesGetters)
  })

  test('We can set an error on a new resource', () => {
    resourcesActions.setResourceFetchError({ iri: 'id' })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.ERROR)
    expect(resourcesState.current.byId.id.apiState.error).toBeUndefined()
    expect(resourcesState.current.allIds).toStrictEqual(['id'])
    expect(resourcesState.current.currentIds).toStrictEqual(['id'])
  })

  test('We can set an error on a new resource that is no longer current', () => {
    resourcesActions.setResourceFetchError({ iri: 'id', isCurrent: false })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.ERROR)
    expect(resourcesState.current.byId.id.apiState.error).toBeUndefined()
    expect(resourcesState.current.allIds).toStrictEqual(['id'])
    expect(resourcesState.current.currentIds).toStrictEqual([])
  })

  test('We can set an error on a new resource with a fetch error', () => {
    const error: CwaResourceError = createCwaResourceError(new Error('Any error'))
    resourcesActions.setResourceFetchError({ iri: 'id', error })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.ERROR)
    expect(resourcesState.current.byId.id.apiState.error).toStrictEqual(error.asObject)
  })

  test('We can set the status on an existing resource', () => {
    const error: CwaResourceError = createCwaResourceError(new Error('Any error'))
    resourcesActions.setResourceFetchError({ iri: 'id', error })
    expect(resourcesState.current.byId.id.apiState.status).toBe(CwaResourceApiStatuses.ERROR)
    expect(resourcesState.current.byId.id.apiState.error).toStrictEqual(error.asObject)
  })

  test.each([
    {
      showErrorPage: false,
      error: null,
    },
    {
      showErrorPage: true,
      error: null,
    },
    {
      showErrorPage: false,
      error: createCwaResourceError({}),
    },
  ])('If the isPrimary param is $isPrimary and error is $error then we should NOT show an error page', ({ showErrorPage, error }) => {
    vi.spyOn(app, 'showError').mockImplementationOnce(() => {})
    resourcesActions.setResourceFetchError({ showErrorPage, iri: 'id', error })
    expect(app.showError).not.toHaveBeenCalled()
  })

  test('is isPrimary is true and there is an error then showError should be called', () => {
    vi.spyOn(app, 'showError').mockImplementationOnce(() => {})
    const error = createCwaResourceError({ statusMessage: 'teapot', statusCode: 418 })
    resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error, nuxtApp: passThroughNuxtApp })

    const createErrorObj = {
      name: 'cwa-resource-error',
      statusCode: 418,
      statusMessage: 'teapot',
      message: 'teapot',
      cause: 'Resource store returned a bad status code on a primary fetch',
      data: undefined,
    }

    expect(createError).toHaveBeenCalledWith(createErrorObj)
    expect(app.showError).toHaveBeenCalledWith(createErrorObj)
  })

  test('a primary fetch that never reached the API marks the error so the page can say so', () => {
    vi.spyOn(app, 'showError').mockImplementationOnce(() => {})
    const error = createCwaResourceError({ message: 'fetch failed', request: 'https://api.example.com/_api/_/routes//' })
    resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error, nuxtApp: passThroughNuxtApp })

    expect(createError).toHaveBeenCalledWith(expect.objectContaining({ data: { apiUnreachable: true } }))
  })

  test('an API that answered with an error is not marked unreachable', () => {
    vi.spyOn(app, 'showError').mockImplementationOnce(() => {})
    const error = createCwaResourceError({ statusMessage: 'Internal Server Error', statusCode: 500, request: 'https://api.example.com/_api/_/routes//' })
    resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error, nuxtApp: passThroughNuxtApp })

    expect(createError).toHaveBeenCalledWith(expect.objectContaining({ data: undefined }))
  })

  test('the API url tried is never put on the error shown to the visitor', () => {
    vi.spyOn(app, 'showError').mockImplementationOnce(() => {})
    const error = createCwaResourceError({ message: 'fetch failed', request: 'https://internal-api.example.com/_api/_/routes//' })
    resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error, nuxtApp: passThroughNuxtApp })

    expect(JSON.stringify((createError as unknown as Mock).mock.calls)).not.toContain('internal-api.example.com')
  })

  test('forwards the upstream Set-Cookie headers onto our own response', async () => {
    vi.spyOn(app, 'showError').mockImplementationOnce(() => {})
    const responseHeader: { value: string[] | undefined } = { value: undefined }
    vi.spyOn(app, 'useResponseHeader').mockReturnValueOnce(responseHeader as never)

    const error = createCwaResourceError({
      statusMessage: 'unauthorized',
      statusCode: 401,
      response: {
        headers: {
          getSetCookie: () => ['cwa_auth=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict'],
        },
      },
    })

    await resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error, nuxtApp: passThroughNuxtApp })

    expect(app.useResponseHeader).toHaveBeenCalledWith('Set-Cookie')
    expect(responseHeader.value).toEqual(['cwa_auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict'])
  })
})

describe('resources action setResourceFetchError runs its Nuxt composables inside the captured app', () => {
  let resourcesActions: CwaResourcesActionsInterface
  const nuxtAppContext = { active: false }
  const ranInContext: Record<string, boolean> = {}
  const nuxtApp = {
    runWithContext: vi.fn((fn: () => unknown) => {
      nuxtAppContext.active = true
      try {
        return fn()
      }
      finally {
        nuxtAppContext.active = false
      }
    }),
  }

  const requestCookie = { value: 'cwa_auth=1' as string | undefined }

  const cookieError = (statusCode: number) => createCwaResourceError({
    statusMessage: 'status',
    statusCode,
    response: {
      headers: {
        getSetCookie: () => ['cwa_auth=; Path=/; Max-Age=0'],
      },
    },
  })

  beforeEach(() => {
    vi.restoreAllMocks()
    nuxtApp.runWithContext.mockClear()
    const resourcesState = state()
    resourcesActions = actions(resourcesState, getters(resourcesState))
    for (const key of Object.keys(ranInContext)) {
      delete ranInContext[key]
    }
    vi.spyOn(app, 'showError').mockImplementation((() => {
      ranInContext.showError = nuxtAppContext.active
    }) as never)
    vi.spyOn(app, 'useResponseHeader').mockImplementation((() => {
      ranInContext.useResponseHeader = nuxtAppContext.active
      return { value: undefined }
    }) as never)
    vi.spyOn(app, 'useRequestURL').mockImplementation((() => {
      ranInContext.useRequestURL = nuxtAppContext.active
      return new URL('https://example.com/page?q=1')
    }) as never)
    vi.spyOn(app, 'navigateTo').mockImplementation((() => {
      ranInContext.navigateTo = nuxtAppContext.active
      return Promise.resolve()
    }) as never)
    vi.spyOn(app, 'useRequestHeaders').mockImplementation((() => {
      ranInContext.useRequestHeaders = nuxtAppContext.active
      return { cookie: requestCookie.value }
    }) as never)
    requestCookie.value = 'cwa_auth=1'
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('showError runs inside the captured app', async () => {
    await resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error: createCwaResourceError({ statusCode: 404 }), nuxtApp: nuxtApp as never })

    expect(nuxtApp.runWithContext).toHaveBeenCalledTimes(1)
    expect(app.showError).toHaveBeenCalledTimes(1)
    expect(ranInContext.showError).toBe(true)
  })

  test('useResponseHeader forwards Set-Cookie inside the captured app', async () => {
    await resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error: cookieError(418), nuxtApp: nuxtApp as never })

    expect(nuxtApp.runWithContext).toHaveBeenCalledTimes(1)
    expect(app.useResponseHeader).toHaveBeenCalledWith('Set-Cookie')
    expect(ranInContext.useResponseHeader).toBe(true)
    expect(ranInContext.showError).toBe(true)
  })

  test('useRequestURL reads the request inside the captured app for a server-side 401', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })

    await resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error: cookieError(401), nuxtApp: nuxtApp as never })

    expect(nuxtApp.runWithContext).toHaveBeenCalledTimes(1)
    expect(app.useRequestURL).toHaveBeenCalledTimes(1)
    expect(ranInContext.useRequestURL).toBe(true)
  })

  test('navigateTo issues the 302 inside the captured app for a server-side 403', async () => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })

    await resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error: cookieError(403), nuxtApp: nuxtApp as never })

    expect(nuxtApp.runWithContext).toHaveBeenCalledTimes(1)
    expect(app.navigateTo).toHaveBeenCalledWith('/page?q=1', { redirectCode: 302 })
    expect(ranInContext.navigateTo).toBe(true)
    expect(app.showError).not.toHaveBeenCalled()
  })

  test.each([
    ['no longer carries the cookie the API cleared', 'api_components=x'],
    ['carries no cookies at all', undefined],
  ])('a server-side 401 whose request %s shows the error instead of redirecting, so a page that clears the session redirects exactly once', async (_, cookie) => {
    vi.spyOn(processComposables, 'useProcess').mockReturnValue({ isClient: false, isServer: true })
    requestCookie.value = cookie

    await resourcesActions.setResourceFetchError({ showErrorPage: true, iri: 'id', error: cookieError(401), nuxtApp: nuxtApp as never })

    expect(app.navigateTo).not.toHaveBeenCalled()
    expect(app.showError).toHaveBeenCalledTimes(1)
    expect(ranInContext.useRequestHeaders).toBe(true)
  })
})

describe('resources action -> setResourceFetchStatus dynamic position', () => {
  test('keeps a dynamic position\'s data, and the path it was resolved for, while it is re-fetched for another path (#368)', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const iri = '/_/component_positions/dynamic-pos'
    resourcesState.current.byId[iri] = {
      apiState: {
        status: CwaResourceApiStatuses.SUCCESS,
        headers: { path: '/page-a' },
        fetchedAt: 1000,
      },
      data: {
        '@id': iri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: true, isDynamicPosition: true },
      },
    }
    resourcesState.current.allIds.push(iri)

    resourcesActions.setResourceFetchStatus({ iri, isComplete: false, path: '/page-b', headers: { path: '/page-b' } })
    expect(resourcesState.current.byId[iri].data).toEqual({
      '@id': iri,
      '@type': 'ComponentPosition',
      '_metadata': { persisted: true, isDynamicPosition: true },
    })
    expect(resourcesState.current.byId[iri].apiState.headers).toEqual({ path: '/page-a' })
  })

  test('retains data when dynamic position headers path matches', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const iri = '/_/component_positions/dynamic-pos'
    const originalData = {
      '@id': iri,
      '@type': 'ComponentPosition',
      '_metadata': { persisted: true, isDynamicPosition: true },
    }
    resourcesState.current.byId[iri] = {
      apiState: {
        status: CwaResourceApiStatuses.SUCCESS,
        headers: { path: '/page-a' },
        fetchedAt: 1000,
      },
      data: originalData,
    }
    resourcesState.current.allIds.push(iri)

    resourcesActions.setResourceFetchStatus({ iri, isComplete: false, path: '/page-a', headers: { path: '/page-a' } })
    expect(resourcesState.current.byId[iri].data).toBeDefined()
  })
})

describe('resources action -> saveResource', () => {
  const resourcesState = state()
  const resourcesGetters = getters(resourcesState)
  const resourcesActions = actions(resourcesState, resourcesGetters)

  test.each([{ action: 'save' }, { action: 'overwrite' }])('We can $action a new resource', ({ action }) => {
    const resource = {
      '@id': 'id',
      '@type': 'type',
      '_metadata': {
        persisted: false,
      },
      action,
    }
    resourcesActions.saveResource({
      resource,
      isNew: true,
      path: '/my-path',
    })
    expect(resourcesState.new.byId).toStrictEqual({
      id: {
        path: '/my-path',
        resource,
      },
    })
    expect(resourcesState.new.allIds).toStrictEqual(['id'])
  })

  test.each([{ action: 'save' }, { action: 'overwrite' }])('We can $action a current resource', ({ action }) => {
    const resource = {
      '@id': 'id',
      '@type': 'type',
      '_metadata': {
        persisted: false,
      },
      action,
    }
    resourcesActions.saveResource({
      resource,
    })
    expect(resourcesState.current.byId.id.data).toStrictEqual(resource)
    expect(resourcesState.current.allIds).toStrictEqual(['id'])
    expect(resourcesState.current.currentIds).toStrictEqual([])
  })

  test('saveResource does not add a newly created resource to currentIds (#198: prevents OutdatedContentNotice on admin CRUD)', () => {
    resourcesState.current.currentIds = []
    const resource = { '@id': '/_/pages/new-uuid', '@type': 'Page', '_metadata': { persisted: true } }
    resourcesActions.saveResource({ resource })
    expect(resourcesState.current.byId['/_/pages/new-uuid'].data).toStrictEqual(resource)
    expect(resourcesState.current.allIds).toContain('/_/pages/new-uuid')
    expect(resourcesState.current.currentIds).toStrictEqual([])
  })

  test('saveResource keeps resource in currentIds when it was already present (PATCH on currently-displayed resource)', () => {
    resourcesState.current.byId['already-current'] = { apiState: { status: undefined } }
    resourcesState.current.allIds.push('already-current')
    resourcesState.current.currentIds = ['already-current']
    const resource = { '@id': 'already-current', '@type': 'type', '_metadata': { persisted: true }, 'title': 'updated' }
    resourcesActions.saveResource({ resource })
    expect(resourcesState.current.byId['already-current'].data).toStrictEqual(resource)
    expect(resourcesState.current.currentIds).toStrictEqual(['already-current'])
  })

  test('A new resource will not be saved if it is the same as an existing resource', () => {
    vi.spyOn(ResourceUtils, 'isCwaResourceSame').mockImplementationOnce(() => {
      return true
    })

    resourcesState.new = {
      byId: {},
      allIds: [],
    }
    resourcesState.current.byId = {
      id: {
        apiState: {
          status: undefined,
        },
        data: {
          '@id': 'id',
          '@type': 'MyType',
        },
      },
    }
    resourcesState.current.currentIds = ['id']
    const resource = {
      '@id': 'id',
      '@type': 'type',
      '_metadata': {
        persisted: false,
      },
      'action': 'something new',
    }
    resourcesActions.saveResource({
      resource,
      isNew: true,
      path: '/my-path',
    })
    expect(resourcesState.new).toStrictEqual({
      byId: {},
      allIds: [],
    })
  })

  test('saveResource does not map when resource has no publishable metadata', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const resource = {
      '@id': '/component/comp-1',
      '@type': 'Component',
      '_metadata': { persisted: true },
    }
    resourcesActions.saveResource({ resource })
    expect(resourcesState.current.publishableMapping).toEqual([])
  })

  test('saveResource does not map when published component has no draftResource', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const resource = {
      '@id': '/component/published-1',
      '@type': 'Component',
      '_metadata': { persisted: true, publishable: { published: true, publishedAt: '2024-01-01' } },
    }
    resourcesActions.saveResource({ resource })
    expect(resourcesState.current.publishableMapping).toEqual([])
  })

  test('saveResource does not map when draft component has no publishedResource', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const resource = {
      '@id': '/component/draft-1',
      '@type': 'Component',
      '_metadata': { persisted: true, publishable: { published: false, publishedAt: '2024-01-01' } },
    }
    resourcesActions.saveResource({ resource })
    expect(resourcesState.current.publishableMapping).toEqual([])
  })

  test('saveResource maps a published component to its draft', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const publishedIri = '/component/published-1'
    const draftIri = '/component/draft-1'
    const resource = {
      '@id': publishedIri,
      '@type': 'Component',
      '_metadata': { persisted: true, publishable: { published: true, publishedAt: '2024-01-01' } },
      'draftResource': draftIri,
    }
    resourcesActions.saveResource({ resource })

    expect(resourcesState.current.publishableMapping).toEqual([{ publishedIri, draftIri }])
  })

  test('saveResource maps a draft component to its published version', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const publishedIri = '/component/published-1'
    const draftIri = '/component/draft-1'
    const resource = {
      '@id': draftIri,
      '@type': 'Component',
      '_metadata': { persisted: true, publishable: { published: false, publishedAt: '2024-01-01' } },
      'publishedResource': publishedIri,
    }
    resourcesActions.saveResource({ resource })

    expect(resourcesState.current.publishableMapping).toEqual([{ publishedIri, draftIri }])
  })

  test('saveResource maps a position to its component', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const positionIri = '/_/component_positions/pos-1'
    const componentIri = '/component/comp-1'
    const resource = {
      '@id': positionIri,
      '@type': 'ComponentPosition',
      '_metadata': { persisted: true },
      'component': componentIri,
    }
    resourcesActions.saveResource({ resource })

    expect(resourcesState.current.positionsByComponent[componentIri]).toContain(positionIri)
  })
})

describe('resources action -> clearResources', () => {
  test('clears all current and new resource state', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    resourcesState.current.byId = {
      '/some/resource': { apiState: { status: undefined }, data: { '@id': '/some/resource', '@type': 'Component', '_metadata': { persisted: true } } },
    }
    resourcesState.current.allIds = ['/some/resource']
    resourcesState.current.currentIds = ['/some/resource']
    resourcesState.current.publishableMapping = [{ publishedIri: '/component/a', draftIri: '/component/b' }]
    resourcesState.current.positionsByComponent = { '/component/a': ['/_/component_positions/1'] }
    resourcesState.new.byId = { '/some/new': { resource: { '@id': '/some/new', '@type': 'Component', '_metadata': { persisted: false } } } }
    resourcesState.new.allIds = ['/some/new']

    resourcesActions.clearResources()

    expect(resourcesState.current.byId).toEqual({})
    expect(resourcesState.current.allIds).toEqual([])
    expect(resourcesState.current.currentIds).toEqual([])
    expect(resourcesState.current.publishableMapping).toEqual([])
    expect(resourcesState.current.positionsByComponent).toEqual({})
    expect(resourcesState.new.byId).toEqual({})
    expect(resourcesState.new.allIds).toEqual([])
  })
})

describe('resources action -> saveResource drops the embedded JSON-LD context (#259)', () => {
  function apiResource() {
    return {
      '@context': '/_api/contexts/HeroSection',
      '@id': '/component/hero_sections/1',
      '@type': 'HeroSection',
      'title': 'Hero',
      '_metadata': {
        '@context': { '@vocab': '/_api/docs.jsonld#', 'hydra': 'http://www.w3.org/ns/hydra/core#' },
        '@type': 'ComponentMetadata',
        '@id': '/.well-known/genid/1',
        'persisted': true,
        'publishable': { published: true, publishedAt: null },
      },
    }
  }
  const expectedMetadata = {
    '@type': 'ComponentMetadata',
    '@id': '/.well-known/genid/1',
    'persisted': true,
    'publishable': { published: true, publishedAt: null },
  }

  function setup() {
    const resourcesState = state()
    const resourcesActions = actions(resourcesState, getters(resourcesState))
    return { resourcesState, resourcesActions }
  }

  test('a saved resource keeps every _metadata field but @context, and its own top-level @context', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: apiResource() })
    const saved = resourcesState.current.byId['/component/hero_sections/1']?.data
    expect(saved?._metadata).toStrictEqual(expectedMetadata)
    expect(saved?.['@context']).toBe('/_api/contexts/HeroSection')
    expect(saved?.title).toBe('Hero')
  })

  test('a resource staged as new, as Mercure and revalidation save it, is staged and merged without its _metadata @context', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: apiResource(), isNew: true, path: '/' })
    expect(resourcesState.new.byId['/component/hero_sections/1']?.resource._metadata).toStrictEqual(expectedMetadata)
    resourcesActions.mergeNewResources()
    expect(resourcesState.current.byId['/component/hero_sections/1']?.data?._metadata).toStrictEqual(expectedMetadata)
  })

  test('the object the caller passed is left unchanged', () => {
    const { resourcesActions } = setup()
    const resource = apiResource()
    resourcesActions.saveResource({ resource })
    resourcesActions.saveResource({ resource, isNew: true, path: '/' })
    expect(resource).toStrictEqual(apiResource())
  })

  test('a resource with no embedded context is stored as given', () => {
    const { resourcesState, resourcesActions } = setup()
    const resource = { '@id': '/component/hero_sections/2', '@type': 'HeroSection', '_metadata': { persisted: true } }
    resourcesActions.saveResource({ resource })
    expect(toRaw(resourcesState.current.byId['/component/hero_sections/2']?.data)).toBe(resource)
  })
})

describe('resources action -> deleteResource of a position (#259)', () => {
  const positionIri = '/_/component_positions/to-delete'
  const ownGroupIri = '/_/component_groups/own'
  const otherGroupIri = '/_/component_groups/other'

  function setup(withOwnGroup: boolean) {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)
    resourcesActions.saveResource({ resource: { '@id': positionIri, '@type': 'ComponentPosition', 'componentGroup': ownGroupIri, '_metadata': { persisted: true } } })
    if (withOwnGroup) {
      resourcesActions.saveResource({ resource: { '@id': ownGroupIri, '@type': 'ComponentGroup', 'componentPositions': [positionIri, '/_/component_positions/keep'], '_metadata': { persisted: true } } })
    }
    resourcesActions.saveResource({ resource: { '@id': otherGroupIri, '@type': 'ComponentGroup', 'componentPositions': ['/_/component_positions/other', positionIri], '_metadata': { persisted: true } } })
    return { resourcesState, resourcesGetters, resourcesActions }
  }

  test('deleting a position removes it from the group named by its componentGroup', () => {
    const { resourcesState, resourcesActions } = setup(true)
    resourcesActions.deleteResource({ resource: positionIri })
    expect(resourcesState.current.byId[ownGroupIri]?.data?.componentPositions).toEqual(['/_/component_positions/keep'])
    expect(resourcesState.current.byId[positionIri]).toBeUndefined()
  })

  test('deleting a position whose group is stored leaves every other group untouched', () => {
    const { resourcesActions, resourcesState } = setup(true)
    resourcesActions.deleteResource({ resource: positionIri })
    expect(resourcesState.current.byId[otherGroupIri]?.data?.componentPositions).toEqual(['/_/component_positions/other', positionIri])
  })

  test('deleting a position whose group is not stored still removes it from every group that lists it', () => {
    const { resourcesActions, resourcesState } = setup(false)
    resourcesActions.deleteResource({ resource: positionIri })
    expect(resourcesState.current.byId[otherGroupIri]?.data?.componentPositions).toEqual(['/_/component_positions/other'])
  })

  test('deleting a position only rewrites the component mappings that list it', () => {
    const { resourcesActions, resourcesState } = setup(true)
    resourcesState.current.positionsByComponent = {
      '/component/with': ['/_/component_positions/keep', positionIri],
      '/component/without': ['/_/component_positions/keep'],
    }
    const untouched = resourcesState.current.positionsByComponent['/component/without']
    resourcesActions.deleteResource({ resource: positionIri })
    expect(resourcesState.current.positionsByComponent['/component/with']).toEqual(['/_/component_positions/keep'])
    expect(resourcesState.current.positionsByComponent['/component/without']).toBe(untouched)
  })
})

describe('resources action -> componentGroupIds, the component groups index (#259)', () => {
  const groupIri = '/_/component_groups/group'
  const groupResource = { '@id': groupIri, '@type': 'ComponentGroup', 'reference': 'ref', 'componentPositions': [], '_metadata': { persisted: true } }

  function setup() {
    const resourcesState = state()
    const resourcesActions = actions(resourcesState, getters(resourcesState))
    return { resourcesState, resourcesActions }
  }

  test('a group is listed once when it is fetched and saved, and other resources are never listed', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.setResourceFetchStatus({ iri: groupIri, isComplete: false, path: groupIri })
    resourcesActions.saveResource({ resource: groupResource })
    resourcesActions.setResourceFetchStatus({ iri: groupIri, isComplete: true, path: groupIri, headers: {} })
    resourcesActions.saveResource({ resource: { '@id': '/component/a', '@type': 'Component', '_metadata': { persisted: true } } })
    resourcesActions.saveResource({ resource: { '@id': '/_/component_positions/a', '@type': 'ComponentPosition', '_metadata': { persisted: true } } })
    expect(resourcesState.current.componentGroupIds).toEqual([groupIri])
  })

  test('a group fetched by its reference is found by that reference under the IRI the API returned', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)
    const lookupPath = '/_/component_groups/ref'
    resourcesActions.setResourceFetchStatus({ iri: lookupPath, isComplete: false, path: lookupPath })
    resourcesActions.saveResource({ resource: groupResource })
    resourcesActions.setResourceFetchStatus({ iri: lookupPath, isComplete: true, path: lookupPath, headers: {}, responseIri: groupIri })
    expect(resourcesState.current.componentGroupIds).toEqual([lookupPath, groupIri])
    expect(resourcesGetters.componentGroupByReference.value('ref')).toBe(resourcesState.current.byId[groupIri])
  })

  test('a group is no longer listed after it is deleted', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: groupResource })
    resourcesActions.deleteResource({ resource: groupIri })
    expect(resourcesState.current.componentGroupIds).toEqual([])
  })

  test('a group is no longer listed after it is evicted, and is listed once when saved again', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: groupResource })
    resourcesActions.evictResources([groupIri])
    expect(resourcesState.current.componentGroupIds).toEqual([])
    resourcesActions.saveResource({ resource: groupResource })
    expect(resourcesState.current.componentGroupIds).toEqual([groupIri])
  })

  test('no group is listed after the resources are cleared', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: groupResource })
    resourcesActions.clearResources()
    expect(resourcesState.current.componentGroupIds).toEqual([])
  })

  test('a group added by merging new resources is listed once', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: groupResource, isNew: true, path: '/' })
    resourcesActions.mergeNewResources()
    resourcesActions.saveResource({ resource: groupResource, isNew: true, path: '/' })
    resourcesActions.mergeNewResources()
    expect(resourcesState.current.componentGroupIds).toEqual([groupIri])
  })
})

describe('resources action -> evictResources (#257 route-cache LRU)', () => {
  function buildState() {
    const resourcesState = state()
    resourcesState.current.byId = {
      '/component/keep': { apiState: { status: undefined }, data: { '@id': '/component/keep', '@type': 'Component', '_metadata': { persisted: true } } },
      '/component/gone': { apiState: { status: undefined }, data: { '@id': '/component/gone', '@type': 'Component', '_metadata': { persisted: true } } },
      '/_/component_positions/1': { apiState: { status: undefined }, data: { '@id': '/_/component_positions/1', '@type': 'ComponentPosition', '_metadata': { persisted: true } } },
    }
    resourcesState.current.allIds = ['/component/keep', '/component/gone', '/_/component_positions/1']
    resourcesState.current.publishableMapping = [{ publishedIri: '/component/gone', draftIri: '/component/gone-draft' }, { publishedIri: '/component/keep', draftIri: '/component/keep-draft' }]
    resourcesState.current.positionsByComponent = { '/component/gone': ['/_/component_positions/1'], '/component/keep': ['/_/component_positions/1'] }
    return resourcesState
  }

  test('does nothing for an empty list', () => {
    const resourcesState = buildState()
    const before = { ...resourcesState.current.byId }
    actions(resourcesState, getters(resourcesState)).evictResources([])
    expect(resourcesState.current.byId).toEqual(before)
  })

  test('removes the resources from byId and allIds, leaving others intact', () => {
    const resourcesState = buildState()
    actions(resourcesState, getters(resourcesState)).evictResources(['/component/gone'])
    expect(resourcesState.current.byId['/component/gone']).toBeUndefined()
    expect(resourcesState.current.byId['/component/keep']).toBeDefined()
    expect(resourcesState.current.allIds).toEqual(['/component/keep', '/_/component_positions/1'])
  })

  test('cleans mapping entries: publishableMapping rows and component→positions references', () => {
    const resourcesState = buildState()
    actions(resourcesState, getters(resourcesState)).evictResources(['/component/gone', '/_/component_positions/1'])
    expect(resourcesState.current.publishableMapping).toEqual([{ publishedIri: '/component/keep', draftIri: '/component/keep-draft' }])
    expect(resourcesState.current.positionsByComponent['/component/gone']).toBeUndefined()
    expect(resourcesState.current.positionsByComponent['/component/keep']).toEqual([])
  })
})

describe('resources action -> resetNewResource', () => {
  test('does nothing when adding.value is undefined', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    resourcesState.adding.value = undefined
    resourcesActions.resetNewResource()
    expect(resourcesState.adding.value).toBeUndefined()
  })

  test('handles clearPositionFromGroup when position resource has no data', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const resourceIri = '__new__'
    resourcesState.current.byId[resourceIri] = { apiState: { status: undefined } }
    resourcesState.current.allIds.push(resourceIri)
    resourcesState.adding.value = { resource: resourceIri }

    resourcesActions.resetNewResource()
    expect(resourcesState.adding.value).toBeUndefined()
  })

  test('handles clearPositionFromGroup when position resource has no componentGroup', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const resourceIri = '__new__'
    resourcesState.current.byId[resourceIri] = {
      apiState: { status: undefined },
      data: {
        '@id': resourceIri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: false },
        // no componentGroup
      },
    }
    resourcesState.current.allIds.push(resourceIri)
    resourcesState.adding.value = { resource: resourceIri }

    resourcesActions.resetNewResource()
    expect(resourcesState.adding.value).toBeUndefined()
  })

  test('handles clearPositionFromGroup when componentGroup has no data', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const groupIri = '/_/component_groups/group-1'
    const resourceIri = '__new__'
    resourcesState.current.byId[groupIri] = { apiState: { status: undefined } } // no data
    resourcesState.current.byId[resourceIri] = {
      apiState: { status: undefined },
      data: {
        '@id': resourceIri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: false },
        'componentGroup': groupIri,
      },
    }
    resourcesState.current.allIds.push(groupIri, resourceIri)
    resourcesState.adding.value = { resource: resourceIri }

    resourcesActions.resetNewResource()
    expect(resourcesState.adding.value).toBeUndefined()
  })

  test('deletes the resource and clears adding when adding.value.resource is set (no position)', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const groupIri = '/_/component_groups/group-1'
    const resourceIri = '__new__'
    resourcesState.current.byId[groupIri] = {
      apiState: { status: undefined },
      data: {
        '@id': groupIri,
        '@type': 'ComponentGroup',
        '_metadata': { persisted: true },
        'componentPositions': [resourceIri],
      },
    }
    resourcesState.current.allIds.push(groupIri)

    resourcesState.current.byId[resourceIri] = {
      apiState: { status: undefined },
      data: {
        '@id': resourceIri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: false },
        'componentGroup': groupIri,
      },
    }
    resourcesState.current.allIds.push(resourceIri)
    resourcesState.adding.value = { resource: resourceIri }

    resourcesActions.resetNewResource()

    expect(resourcesState.adding.value).toBeUndefined()
    expect(resourcesState.current.byId[resourceIri]).toBeUndefined()
  })

  test('deletes both position and resource when adding.value.position is set', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const groupIri = '/_/component_groups/group-1'
    const positionIri = '/_/component_positions/__new__'
    const resourceIri = '__new__'

    resourcesState.current.byId[groupIri] = {
      apiState: { status: undefined },
      data: {
        '@id': groupIri,
        '@type': 'ComponentGroup',
        '_metadata': { persisted: true },
        'componentPositions': [positionIri],
      },
    }
    resourcesState.current.allIds.push(groupIri)

    resourcesState.current.byId[positionIri] = {
      apiState: { status: undefined },
      data: {
        '@id': positionIri,
        '@type': 'ComponentPosition',
        '_metadata': { persisted: false },
        'componentGroup': groupIri,
      },
    }
    resourcesState.current.allIds.push(positionIri)

    resourcesState.current.byId[resourceIri] = {
      apiState: { status: undefined },
      data: {
        '@id': resourceIri,
        '@type': 'Component',
        '_metadata': { persisted: false },
      },
    }
    resourcesState.current.allIds.push(resourceIri)
    resourcesState.adding.value = { resource: resourceIri, position: positionIri }

    resourcesActions.resetNewResource()

    expect(resourcesState.adding.value).toBeUndefined()
    expect(resourcesState.current.byId[positionIri]).toBeUndefined()
    expect(resourcesState.current.byId[resourceIri]).toBeUndefined()
  })
})

describe('resources action -> initNewResource', () => {
  test('creates a new component resource and sets adding state (addAfter null, no pageDataProperty)', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const addResourceEvent = {
      addAfter: null,
      targetIri: '/_/component_groups/group-1',
      closest: { group: '/_/component_groups/group-1', position: '/_/component_positions/pos-1' },
    }

    resourcesActions.initNewResource(addResourceEvent, 'Component', '/components', false, false)

    expect(resourcesState.adding.value?.resource).toBe('__new__')
    expect(resourcesState.adding.value?.position).toBeUndefined()
  })

  test('creates position resource when addAfter is set', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const addResourceEvent = {
      addAfter: true,
      targetIri: '/_/component_positions/pos-1',
      closest: { group: '/_/component_groups/group-1', position: '/_/component_positions/pos-1' },
    }

    resourcesActions.initNewResource(addResourceEvent, 'Component', '/components', false, false)

    expect(resourcesState.adding.value?.resource).toBe('__new__')
    expect(resourcesState.adding.value?.position).toBe('/_/component_positions/__new__')
  })

  test('adds new resource to existing group componentPositions when closestGroup has data', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const groupIri = '/_/component_groups/group-1'
    const existingPositionIri = '/_/component_positions/existing-1'
    resourcesState.current.byId[groupIri] = {
      apiState: { status: undefined },
      data: {
        '@id': groupIri,
        '@type': 'ComponentGroup',
        '_metadata': { persisted: true },
        'componentPositions': [existingPositionIri],
      },
    }
    resourcesState.current.allIds.push(groupIri)

    const addResourceEvent = {
      addAfter: true,
      targetIri: existingPositionIri,
      closest: { group: groupIri, position: existingPositionIri },
    }
    resourcesActions.initNewResource(addResourceEvent, 'Component', '/components', false, false)

    const groupData = resourcesState.current.byId[groupIri].data
    expect(groupData?.componentPositions).toContain('/_/component_positions/__new__')
  })

  test('creates a ComponentPosition resource (type ComponentPosition)', () => {
    const resourcesState = state()
    const resourcesGetters = getters(resourcesState)
    const resourcesActions = actions(resourcesState, resourcesGetters)

    const addResourceEvent = {
      addAfter: null,
      targetIri: '/_/component_groups/group-1',
      closest: { group: '/_/component_groups/group-1' },
    }

    resourcesActions.initNewResource(addResourceEvent, 'ComponentPosition', '/component_positions', false, false)

    const newResource = resourcesState.current.byId['__new__']
    expect(newResource?.data?.['@type']).toBe('ComponentPosition')
    expect(newResource?.data?.componentGroup).toBe('/_/component_groups/group-1')
  })
})

function countingList(iris: string[]) {
  const counter = { reads: 0 }
  const listed = iris.length
  const list = new Proxy(iris, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key) && Number(key) < listed) {
        counter.reads++
      }
      return Reflect.get(target, key, receiver)
    },
  })
  return { list, counter }
}

describe('resources action -> allIds index (#259)', () => {
  const a = '/component/a'
  const b = '/component/b'
  const c = '/component/c'
  const d = '/component/d'
  const e = '/component/e'

  function component(iri: string, extra: Record<string, unknown> = {}) {
    return { '@id': iri, '@type': 'Component', '_metadata': { persisted: true }, ...extra }
  }

  function setup() {
    const resourcesState = state()
    return { resourcesState, resourcesActions: actions(resourcesState, getters(resourcesState)) }
  }

  test('allIds never lists an IRI twice after it is saved, evicted and saved again', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: component(a) })
    resourcesActions.saveResource({ resource: component(b) })
    resourcesActions.setResourceFetchStatus({ iri: a, isComplete: false, path: a })
    resourcesActions.evictResources([a])
    resourcesActions.setResourceFetchStatus({ iri: a, isComplete: false, path: a })
    resourcesActions.saveResource({ resource: component(a) })
    resourcesActions.setResourceFetchStatus({ iri: a, isComplete: true, path: a, headers: {} })
    resourcesActions.saveResource({ resource: component(a) })
    expect(resourcesState.current.allIds).toEqual([b, a])
  })

  test('allIds and byId hold the same IRIs after delete, evict, clear and merge', () => {
    const { resourcesState, resourcesActions } = setup()
    const expectInStep = (iris: string[]) => {
      expect(resourcesState.current.allIds).toEqual(iris)
      expect(Object.keys(resourcesState.current.byId).sort()).toEqual([...iris].sort())
    }
    for (const iri of [a, b, c, d]) {
      resourcesActions.saveResource({ resource: component(iri) })
    }
    expectInStep([a, b, c, d])
    resourcesActions.deleteResource({ resource: b })
    expectInStep([a, c, d])
    resourcesActions.evictResources([c])
    expectInStep([a, d])
    resourcesActions.saveResource({ resource: component(e), isNew: true, path: '/' })
    resourcesActions.saveResource({ resource: component(d, { title: 'changed' }), isNew: true, path: '/' })
    resourcesActions.mergeNewResources()
    expectInStep([a, d, e])
    resourcesActions.clearResources()
    expectInStep([])
    resourcesActions.saveResource({ resource: component(a) })
    resourcesActions.saveResource({ resource: component(a) })
    expectInStep([a])
  })

  test('an IRI is listed once when it is saved after allIds is replaced with a list of the same length', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: component(a) })
    resourcesActions.saveResource({ resource: component(b) })
    resourcesState.current.allIds = [a, c]
    resourcesActions.saveResource({ resource: component(b) })
    resourcesActions.saveResource({ resource: component(c) })
    expect(resourcesState.current.allIds).toEqual([a, c, b])
  })

  test('an IRI removed from allIds in place is listed again when it is saved', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: component(a) })
    resourcesActions.saveResource({ resource: component(b) })
    resourcesState.current.allIds.splice(0, 1)
    resourcesActions.saveResource({ resource: component(a) })
    expect(resourcesState.current.allIds).toEqual([b, a])
  })

  test('allIds never lists a hydrated IRI twice when it is saved again', () => {
    setActivePinia(createPinia())
    const server = new ResourcesStore('ssr').useStore()
    server.saveResource({ resource: component(a) })
    server.saveResource({ resource: component(b) })
    const pinia = createPinia()
    pinia.state.value['client.resources'] = JSON.parse(JSON.stringify(server.$state))
    setActivePinia(pinia)
    const client = new ResourcesStore('client').useStore()
    client.saveResource({ resource: component(a) })
    client.saveResource({ resource: component(c) })
    expect(client.current.allIds).toEqual([a, b, c])
  })

  test('saving a new IRI does not read the IRIs already in allIds', () => {
    const { resourcesState, resourcesActions } = setup()
    const { list, counter } = countingList(Array.from({ length: 50 }, (_, i) => `/component/listed-${i}`))
    resourcesState.current.allIds = list
    resourcesActions.saveResource({ resource: component(a) })
    counter.reads = 0
    resourcesActions.saveResource({ resource: component(b) })
    resourcesActions.setResourceFetchStatus({ iri: c, isComplete: false, path: c })
    expect(counter.reads).toBe(0)
    expect(resourcesState.current.allIds.slice(-3)).toEqual([a, b, c])
  })
})

describe('resources action -> evictResources without scanning every component (#259)', () => {
  const p = '/_/component_positions/p'
  const q = '/_/component_positions/q'
  const c1 = '/component/c1'
  const c2 = '/component/c2'

  function position(iri: string, componentIri: string) {
    return { '@id': iri, '@type': 'ComponentPosition', 'component': componentIri, '_metadata': { persisted: true } }
  }

  function setup() {
    const resourcesState = state()
    return { resourcesState, resourcesActions: actions(resourcesState, getters(resourcesState)) }
  }

  test('evicting a position removes it from every component that lists it, including a component it no longer holds', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: position(p, c1) })
    resourcesActions.saveResource({ resource: position(p, c2) })
    resourcesActions.saveResource({ resource: position(q, c1) })
    expect(resourcesState.current.positionsByComponent).toEqual({ [c1]: [p, q], [c2]: [p] })
    resourcesActions.evictResources([p])
    expect(resourcesState.current.positionsByComponent).toEqual({ [c1]: [q], [c2]: [] })
  })

  test('evicting a position does not read the positions of components that do not list it', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.saveResource({ resource: position(p, c1) })
    resourcesActions.saveResource({ resource: position(q, c1) })
    resourcesActions.evictResources([q])
    const { list, counter } = countingList(Array.from({ length: 50 }, (_, i) => `/_/component_positions/other-${i}`))
    resourcesState.current.positionsByComponent[c2] = list
    counter.reads = 0
    resourcesActions.evictResources([p])
    expect(counter.reads).toBe(0)
    expect(resourcesState.current.positionsByComponent[c1]).toEqual([])
  })
})

describe('resources action -> mergeNewResource applies one held resource for a co-editing admin (#429)', () => {
  let resourcesState: CwaResourcesStateInterface
  let resourcesActions: CwaResourcesActionsInterface

  beforeEach(() => {
    resourcesState = state()
    resourcesActions = actions(resourcesState, getters(resourcesState))
  })

  function hold(resource: Record<string, unknown> & { '@id': string }, path = '/page') {
    resourcesActions.saveResource({ resource: resource as never, isNew: true, path })
  }

  test('only the named IRI leaves the held resources, the others stay held', () => {
    resourcesActions.saveResource({ resource: { '@id': '/component/a', '@type': 'Title', 'title': 'old' } })
    resourcesActions.saveResource({ resource: { '@id': '/component/b', '@type': 'Title', 'title': 'old' } })
    hold({ '@id': '/component/a', '@type': 'Title', 'title': 'new a' })
    hold({ '@id': '/component/b', '@type': 'Title', 'title': 'new b' })

    resourcesActions.mergeNewResource('/component/a')

    expect(resourcesState.current.byId['/component/a']?.data?.title).toBe('new a')
    expect(resourcesState.current.byId['/component/b']?.data?.title).toBe('old')
    expect(resourcesState.new.allIds).toStrictEqual(['/component/b'])
    expect(resourcesState.new.byId['/component/a']).toBeUndefined()
  })

  test('the merged resource keeps the path it was fetched for', () => {
    resourcesActions.saveResource({ resource: { '@id': '/_/component_positions/p', '@type': 'ComponentPosition' } })
    hold({ '@id': '/_/component_positions/p', '@type': 'ComponentPosition', 'component': '/component/a' }, '/page-data/1')

    resourcesActions.mergeNewResource('/_/component_positions/p')

    const apiState = resourcesState.current.byId['/_/component_positions/p']?.apiState
    expect(apiState?.status).toBe(CwaResourceApiStatuses.SUCCESS)
    expect(apiState && 'headers' in apiState ? apiState.headers?.path : undefined).toBe('/page-data/1')
  })

  test('a draft is mapped to its published resource', () => {
    hold({ '@id': '/component/draft', '@type': 'Title', '_metadata': { publishable: { published: false } }, 'publishedResource': '/component/live' })

    resourcesActions.mergeNewResource('/component/draft')

    expect(resourcesState.current.publishableMapping).toStrictEqual([{ draftIri: '/component/draft', publishedIri: '/component/live' }])
  })

  test('a position is indexed against its component', () => {
    hold({ '@id': '/_/component_positions/p', '@type': 'ComponentPosition', 'component': '/component/a' })

    resourcesActions.mergeNewResource('/_/component_positions/p')

    expect(resourcesState.current.positionsByComponent['/component/a']).toStrictEqual(['/_/component_positions/p'])
  })

  test('a group is indexed by its reference', () => {
    hold({ '@id': '/_/component_groups/g', '@type': 'ComponentGroup', 'reference': 'top' })

    resourcesActions.mergeNewResource('/_/component_groups/g')

    expect(resourcesState.current.groupIrisByReference.top).toStrictEqual(['/_/component_groups/g'])
  })

  test('a held delete removes the resource and its mappings', () => {
    resourcesActions.saveResource({ resource: { '@id': '/component/draft', '@type': 'Title', '_metadata': { publishable: { published: false } }, 'publishedResource': '/component/live' } })
    hold({ '@id': '/component/draft' })

    resourcesActions.mergeNewResource('/component/draft')

    expect(resourcesState.current.byId['/component/draft']).toBeUndefined()
    expect(resourcesState.current.publishableMapping).toStrictEqual([])
    expect(resourcesState.new.allIds).toStrictEqual([])
  })

  test('nothing changes when nothing is held for the IRI', () => {
    resourcesActions.saveResource({ resource: { '@id': '/component/a', '@type': 'Title', 'title': 'old' } })

    resourcesActions.mergeNewResource('/component/a')

    expect(resourcesState.current.byId['/component/a']?.data?.title).toBe('old')
  })
})

describe('resources action -> setFieldState (#458)', () => {
  function setup() {
    const resourcesState = state()
    const resourcesActions = actions(resourcesState, getters(resourcesState))
    resourcesState.current.byId['/component/a'] = { apiState: { status: undefined }, data: { '@id': '/component/a', '@type': 'A' } }
    return { resourcesState, resourcesActions }
  }
  const saving = { status: 'saving', waiting: false, slow: false } as const

  test('writes a field\'s state as a new object, so a watcher of the resource\'s states hears it, and keeps the other fields', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.setFieldState({ iri: '/component/a', field: 'title', state: saving })
    const before = resourcesState.current.byId['/component/a']!.fieldStates

    resourcesActions.setFieldState({ iri: '/component/a', field: 'subtitle', state: saving })

    expect(resourcesState.current.byId['/component/a']!.fieldStates).not.toBe(before)
    expect(resourcesState.current.byId['/component/a']!.fieldStates).toStrictEqual({ title: saving, subtitle: saving })
  })

  test('no state removes the field, and leaves a resource that never had one without the key', () => {
    const { resourcesState, resourcesActions } = setup()
    resourcesActions.setFieldState({ iri: '/component/a', field: 'title', state: undefined })
    expect(resourcesState.current.byId['/component/a']).not.toHaveProperty('fieldStates')

    resourcesActions.setFieldState({ iri: '/component/a', field: 'title', state: saving })
    resourcesActions.setFieldState({ iri: '/component/a', field: 'title', state: undefined })

    expect(resourcesState.current.byId['/component/a']!.fieldStates).toStrictEqual({})
  })

  test('a resource not in the store is left out, never created', () => {
    const { resourcesState, resourcesActions } = setup()

    resourcesActions.setFieldState({ iri: '/component/gone', field: 'title', state: saving })

    expect(resourcesState.current.byId['/component/gone']).toBeUndefined()
  })
})
