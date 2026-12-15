// Actions of the resources store: saving, deleting and evicting resources, fetch statuses and new resources.
import { consola } from 'consola'
import { toRaw } from 'vue'
import type { CwaFetchRequestHeaders } from '#cwa/api/fetcher/fetcher'
import type { CwaResourceError } from '#cwa/errors/cwa-resource-error'
import { isApiUnreachable } from '#cwa/errors/api-unreachable'
import {
  CwaResourceTypes,
  getPublishedResourceState,
  getResourceTypeFromIri,
  isCwaResourceSame,
} from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { createError } from 'h3'
import type { CwaResourcesGettersInterface } from './getters'
import type {
  CwaCurrentResourceInterface,
  CwaFieldState,
  CwaResourceApiStateGeneral,
  CwaResourceApiStateSuccess,
  CwaResourcesStateInterface,
} from './state'
import { CwaResourceApiStatuses, NEW_RESOURCE_IRI } from './state'
import { withFieldState } from './field-state-map'
import type { AddResourceEvent } from '#cwa/admin/resource-stack-manager'
import { navigateTo, showError, useRequestHeaders, useRequestURL, useResponseHeader } from 'nuxt/app'
import type { NuxtApp } from 'nuxt/app'
import { parse as parseCookie } from 'set-cookie-parser'
import { type SetCookie, stringifySetCookie } from 'cookie'
import { useProcess } from '#cwa/composables/process'
import { clearsSentCookie } from '#cwa/api/auth/cleared-cookies'

export interface SaveResourceEvent { resource: CwaResource, isNew?: undefined | false }
export interface SaveNewResourceEvent { resource: CwaResource, isNew: true, path: string | undefined }

export interface DeleteResourceEvent { resource: string, noCascade?: boolean }

export interface SetResourceInProgressStatusEvent {
  iri: string
  path: string
  isComplete: false
  headers?: CwaFetchRequestHeaders
}
export interface SetResourceCompletedStatusEvent {
  iri: string
  path?: string
  isComplete: true
  headers: CwaFetchRequestHeaders
  responseIri?: string
}
export interface SetResourceResetStatusEvent {
  iri: string
  path?: undefined
  isComplete: null
}
declare type SetResourceStatusEvent = SetResourceInProgressStatusEvent | SetResourceCompletedStatusEvent | SetResourceResetStatusEvent

export interface RestoreResourceApiStateEvent { iri: string, apiState: CwaResourceApiStateSuccess }

export interface SetFieldStateEvent { iri: string, field: string, state: CwaFieldState | undefined }

export interface SetResourceFetchErrorEvent { iri: string, error?: CwaResourceError, isCurrent?: boolean, showErrorPage?: boolean, nuxtApp: NuxtApp }

interface InitResourceEvent {
  iri: string
  resourcesState: CwaResourcesStateInterface
  isCurrent: boolean
}

export interface CwaResourcesActionsInterface {
  resetNewResource (): void
  initNewResource (addResourceEvent: AddResourceEvent, resourceType: string, endpoint: string, isPublishable: boolean, instantAdd: boolean, defaultData?: { [key: string]: any }): void
  resetCurrentResources (currentIds?: string[]): void
  clearResources (): void
  evictResources (iris: string[]): void
  setResourceFetchStatus (event: SetResourceStatusEvent): void
  setResourceFetchError (event: SetResourceFetchErrorEvent): void
  restoreResourceApiState (event: RestoreResourceApiStateEvent): void
  setFieldState (event: SetFieldStateEvent): void
  saveResource(event: SaveResourceEvent | SaveNewResourceEvent): void
  deleteResource(event: DeleteResourceEvent): void
  mergeNewResource(iri: string): void
  mergeNewResources(): void
}

export default function (resourcesState: CwaResourcesStateInterface, resourcesGetters: CwaResourcesGettersInterface): CwaResourcesActionsInterface {
  let idIndex = new Set<string>()
  let indexedIds: string[] | undefined
  let componentsByPosition = new Map<string, Set<string>>()
  let indexedPositions: object | undefined

  function hasId(iri: string) {
    const ids = toRaw(resourcesState.current.allIds)
    if (ids !== indexedIds || idIndex.size !== ids.length) {
      idIndex = new Set(ids)
      indexedIds = ids
    }
    return idIndex.has(iri)
  }

  function addId(iri: string) {
    if (hasId(iri)) {
      return
    }
    resourcesState.current.allIds.push(iri)
    idIndex.add(iri)
    if (getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT_GROUP && !resourcesState.current.componentGroupIds.includes(iri)) {
      resourcesState.current.componentGroupIds.push(iri)
    }
  }

  function syncPositionIndex() {
    const byComponent = toRaw(resourcesState.current.positionsByComponent)
    if (byComponent !== indexedPositions) {
      componentsByPosition = new Map()
      indexedPositions = byComponent
      for (const componentIri in byComponent) {
        byComponent[componentIri]!.forEach(positionIri => indexPosition(positionIri, componentIri))
      }
    }
  }

  function indexPosition(positionIri: string, componentIri: string) {
    componentsByPosition.get(positionIri)?.add(componentIri) ?? componentsByPosition.set(positionIri, new Set([componentIri]))
  }

  function indexGroup(iri: string, from: unknown, to?: unknown) {
    const index = resourcesState.current.groupIrisByReference
    if (from !== to && typeof from === 'string' && index[from]?.includes(iri)) {
      index[from] = index[from].filter(groupIri => groupIri !== iri)
    }
    if (typeof to === 'string' && getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT_GROUP && !index[to]?.includes(iri)) {
      const order = toRaw(resourcesState.current.componentGroupIds)
      index[to] = [...(index[to] || []), iri].sort((a, b) => order.indexOf(a) - order.indexOf(b))
    }
  }

  function initResource({ iri, resourcesState, isCurrent }: InitResourceEvent): CwaCurrentResourceInterface {
    if (!resourcesState.current.byId[iri]) {
      resourcesState.current.byId[iri] = {
        apiState: {
          status: undefined,
        },
      }
    }
    addId(iri)
    if (isCurrent && !resourcesState.current.currentIds.includes(iri)) {
      resourcesState.current.currentIds.push(iri)
    }
    return resourcesState.current.byId[iri]
  }

  function removeFromList(list: string[], iri: string) {
    const index = list.indexOf(iri)
    index !== -1 && list.splice(index, 1)
  }

  function removePositionFromGroups(positionIri: string, groupIri: string | undefined) {
    const ownGroup = groupIri ? resourcesState.current.byId[groupIri]?.data : undefined
    const groups = ownGroup
      ? [ownGroup]
      : resourcesState.current.componentGroupIds.map(iri => resourcesState.current.byId[iri]?.data)
    for (const group of groups) {
      const componentPositions = group?.componentPositions
      componentPositions && removeFromList(componentPositions, positionIri)
    }
  }

  function deleteResource(event: DeleteResourceEvent): void {
    const resource = resourcesState.current.byId[event.resource]
    if (!resource) {
      return
    }
    const resourceType = getResourceTypeFromIri(event.resource)

    switch (resourceType) {
      case CwaResourceTypes.COMPONENT_POSITION: {
        if (event.noCascade) {
          break
        }
        removePositionFromGroups(event.resource, resource.data?.componentGroup)
        clearPositionToComponentMapping(event.resource)
        break
      }
      case CwaResourceTypes.COMPONENT: {
        if (event.noCascade) {
          clearPublishableMapping(event.resource)
          break
        }
        if (!resource.data) {
          break
        }

        const publishedIri = resourcesGetters.findPublishedComponentIri.value(event.resource)
        const alternativeVersions = [...new Set([...resourcesGetters.findAllPublishableIris.value(event.resource), ...(publishedIri ? [publishedIri] : [])])]
        const hasAlternativeVersion = alternativeVersions.length > 1
        const mappedPositions = [...(resource.data.componentPositions || []), ...(resourcesState.current.positionsByComponent[event.resource] || [])]
        if (hasAlternativeVersion) {
          // nice to do even if we are refreshing the resource from the API to prevent possible delay and flickers?
          const otherVersions = alternativeVersions.filter(altIri => altIri !== (event.resource))
          if (otherVersions.length) {
            const newPositionIri = otherVersions[0]
            for (const positionIri of mappedPositions) {
              const positionResource = resourcesState.current.byId[positionIri]
              if (!positionResource?.data) {
                continue
              }
              positionResource.data.component = newPositionIri
            }
          }
        }
        else {
          for (const positionIri of mappedPositions) {
            const positionResource = resourcesState.current.byId[positionIri]
            if (!positionResource?.data) {
              continue
            }
            if (!positionResource.data._metadata?.isDynamicPosition) {
              // if we are deleting a component because it has been replaced by a live, we should not be deleting the
              // position, it will be being refreshed
              deleteResource({
                resource: positionIri,
              })
            }
            else if (positionResource.data.component === event.resource) {
              delete positionResource.data.component
            }
          }
        }

        clearPublishableMapping(event.resource)
        clearPositionToComponentMapping(event.resource)
        break
      }
    }

    if (hasId(event.resource)) {
      resourcesState.current.allIds = toRaw(resourcesState.current.allIds).filter(iri => iri !== event.resource)
    }
    indexGroup(event.resource, resource.data?.reference)
    removeFromList(resourcesState.current.currentIds, event.resource)
    removeFromList(resourcesState.current.componentGroupIds, event.resource)
    delete resourcesState.current.byId[event.resource]
  }

  function clearPublishableMapping(iri: string) {
    resourcesState.current.publishableMapping = resourcesState.current.publishableMapping.filter((mapping) => {
      return ![mapping.publishedIri, mapping.draftIri].includes(iri)
    })
  }

  function mapPublishableResource(resource: CwaResource) {
    if (!resource['@id'] || getResourceTypeFromIri(resource['@id']) !== CwaResourceTypes.COMPONENT) {
      return
    }
    const isPublished = getPublishedResourceState({ data: resource })
    if (isPublished === undefined) {
      return
    }

    clearPublishableMapping(resource['@id'])
    if (isPublished) {
      if (!resource.draftResource) {
        return
      }
      clearPublishableMapping(resource.draftResource)
      resourcesState.current.publishableMapping.push({
        publishedIri: resource['@id'],
        draftIri: resource.draftResource,
      })
      return
    }

    if (!resource.publishedResource) {
      return
    }
    clearPublishableMapping(resource.publishedResource)
    resourcesState.current.publishableMapping.push({
      publishedIri: resource.publishedResource,
      draftIri: resource['@id'],
    })
  }

  function mapPositionToComponent(resource: CwaResource) {
    if (!resource['@id'] || getResourceTypeFromIri(resource['@id']) !== CwaResourceTypes.COMPONENT_POSITION || !resource.component) {
      return
    }
    const existingPositions = resourcesState.current.positionsByComponent[resource.component] || []

    existingPositions.includes(resource['@id']) === false && existingPositions.push(resource['@id'])
    resourcesState.current.positionsByComponent[resource.component] = existingPositions
    indexPosition(resource['@id'], resource.component)
  }

  function clearPositionToComponentMapping(iri: string) {
    const resourceType = getResourceTypeFromIri(iri)
    if (resourceType === CwaResourceTypes.COMPONENT_POSITION) {
      syncPositionIndex()
      for (const componentIri of componentsByPosition.get(iri) || []) {
        const positionIris = resourcesState.current.positionsByComponent[componentIri]
        if (positionIris?.includes(iri)) {
          resourcesState.current.positionsByComponent[componentIri] = positionIris.filter(pIri => (iri !== pIri))
        }
      }
      componentsByPosition.delete(iri)
      return
    }
    if (resourceType === CwaResourceTypes.COMPONENT) {
      if (resourcesState.current.positionsByComponent[iri]) {
        delete resourcesState.current.positionsByComponent[iri]
      }
    }
  }

  function withoutMetadataContext(resource: CwaResource): CwaResource {
    if (!resource._metadata || !('@context' in resource._metadata)) {
      return resource
    }
    const { '@context': _context, ...metadata } = resource._metadata
    return { ...resource, _metadata: metadata }
  }

  function saveResource(saveEvent: SaveResourceEvent | SaveNewResourceEvent): void {
    const event = { ...saveEvent, resource: withoutMetadataContext(saveEvent.resource) }
    const clearExistingNewResource = () => {
      // todo: test we clear off any pending new resources awaiting merge
      const allIdsIndex = resourcesState.new.allIds.indexOf(iri)
      if (allIdsIndex !== -1) {
        resourcesState.new.allIds.splice(allIdsIndex, 1)
        delete resourcesState.new.byId[iri]
      }
    }

    const iri = event.resource['@id']
    if (event.isNew) {
      const existingResource = resourcesState.current.byId[iri]
      if (existingResource?.data && isCwaResourceSame(existingResource.data, event.resource)) {
        clearExistingNewResource()
        return
      }
      resourcesState.new.byId[iri] = {
        path: event.path,
        resource: event.resource,
      }
      if (!resourcesState.new.allIds.includes(iri)) {
        resourcesState.new.allIds.push(iri)
      }
      return
    }

    const data = initResource({
      resourcesState,
      iri,
      isCurrent: resourcesState.current.currentIds.includes(iri),
    })

    const previous = data.data
    data.data = event.resource
    indexGroup(iri, previous?.reference, event.resource.reference)

    clearExistingNewResource()

    // todo: test we save publishable mapping here
    mapPublishableResource(event.resource)
    mapPositionToComponent(event.resource)
  }

  function mergeNewResource(newId: string): void {
    const newResource = resourcesState.new.byId[newId]
    if (!newResource?.resource) {
      return
    }
    if (Object.keys(newResource.resource).length === 1 && newResource.resource['@id']) {
      deleteResource({
        resource: newId,
      })
      clearPublishableMapping(newId)
      clearPositionToComponentMapping(newId)
      removeFromList(resourcesState.new.allIds, newId)
      delete resourcesState.new.byId[newId]
      return
    }
    saveResource({ resource: newResource.resource })
    resourcesState.current.byId[newId]!.apiState = {
      status: CwaResourceApiStatuses.SUCCESS,
      headers: {
        path: newResource.path,
      },
      fetchedAt: Date.now(),
    }
    if (!resourcesState.current.currentIds.includes(newId)) {
      resourcesState.current.currentIds.push(newId)
    }
  }

  return {
    resetNewResource(): void {
      if (!resourcesState.adding.value) {
        return
      }

      function clearPositionFromGroup(positionIri: string) {
        const positionResource = resourcesGetters.getResource.value(positionIri)
        if (!positionResource?.data) {
          return
        }
        const groupIri = positionResource.data.componentGroup
        if (!groupIri) {
          return
        }
        const componentGroup = resourcesGetters.getResource.value(groupIri)
        if (!componentGroup?.data) {
          return
        }
        const positions = [...componentGroup.data.componentPositions]
        const posIndex = positions.indexOf(positionIri)
        if (posIndex !== -1) {
          positions.splice(posIndex, 1)
        }
        saveResource({
          resource: {
            ...componentGroup.data,
            componentPositions: positions,
          },
        })
      }

      if (resourcesState.adding.value.position) {
        clearPositionFromGroup(resourcesState.adding.value.position)
        deleteResource({ resource: resourcesState.adding.value.position })
      }
      else {
        clearPositionFromGroup(resourcesState.adding.value.resource)
      }
      deleteResource({ resource: resourcesState.adding.value.resource })
      resourcesState.adding.value = undefined
    },
    initNewResource(addResourceEvent: AddResourceEvent, resourceType: string, endpoint: string, isPublishable: boolean, instantAdd: boolean, defaultData?: { [key: string]: any }): void {
      const closestGroup = addResourceEvent.closest.group
      const closestPosition = addResourceEvent.closest.position
      const addingToGroup = addResourceEvent.targetIri === addResourceEvent.closest.group

      const newResource: CwaResource = {
        ...defaultData,
        '@id': NEW_RESOURCE_IRI,
        '@type': resourceType,
        '_metadata': {
          adding: {
            instantAdd,
            endpoint,
            isPublishable,
          },
          persisted: false,
        },
      }

      // also add a position resource as a temporary resource if we are not adding a dynamnic position
      let position: string | undefined
      let positionResource: CwaResource | undefined

      if (resourceType === 'ComponentPosition') {
        newResource.componentGroup = closestGroup
      }
      else if (addResourceEvent.addAfter !== null) {
        position = `/_/component_positions/${NEW_RESOURCE_IRI}`

        // update the resource to reference that it is in this position
        newResource.componentPositions = [position]

        positionResource = {
          '@id': position,
          '@type': 'ComponentPosition',
          'component': NEW_RESOURCE_IRI,
          'componentGroup': closestGroup,
          '_metadata': {
            persisted: false,
          },
        }

        saveResource({
          resource: positionResource,
        })
      }
      else if (!addResourceEvent.pageDataProperty) {
        newResource.componentPositions = [addResourceEvent.closest.position]
      }

      const newPosition = positionResource || (newResource['@type'] === 'ComponentPosition' ? newResource : undefined)

      if (!addingToGroup && closestPosition && newPosition) {
        const positionSortValue = resourcesGetters.getPositionSortDisplayNumber.value(closestPosition)
        if (positionSortValue !== undefined) {
          newPosition._metadata.sortDisplayNumber = addResourceEvent?.addAfter ? positionSortValue + 1 : positionSortValue
        }
      }

      // finish saving the new resource with any modifications arising from if we need a position as well
      saveResource({
        resource: newResource,
      })

      // set IRI references to these new resource
      resourcesState.adding.value = {
        resource: NEW_RESOURCE_IRI,
        position,
      }

      if (closestGroup && newPosition) {
        const groupResource = resourcesGetters.getResource.value(closestGroup)
        if (groupResource?.data) {
          const existingPositionIris = groupResource.data.componentPositions

          // add to start or end of component group
          if (addingToGroup && existingPositionIris) {
            newPosition._metadata.sortDisplayNumber = addResourceEvent?.addAfter ? existingPositionIris.length + 1 : 1
          }

          const updatedGroupResource = {
            ...groupResource.data,
            componentPositions: [...(existingPositionIris || []), (position || NEW_RESOURCE_IRI)],
          }
          saveResource({
            resource: updatedGroupResource,
          })
        }
      }
    },
    deleteResource,
    mergeNewResource,
    mergeNewResources(): void {
      for (const newId of [...resourcesState.new.allIds]) {
        mergeNewResource(newId)
      }
    },
    resetCurrentResources(currentIds?: string[]): void {
      if (currentIds) {
        for (const currentId of currentIds) {
          if (!resourcesState.current.byId[currentId]) {
            throw new Error(`Cannot set current resource ID '${currentId}'. It does not exist.`)
          }
          const currentState = resourcesState.current.byId[currentId].apiState

          // not an error and has been successful in the past
          if (currentState.status !== CwaResourceApiStatuses.ERROR && currentState.headers) {
            resourcesState.current.byId[currentId].apiState = {
              status: currentState.path === currentId ? CwaResourceApiStatuses.SUCCESS : currentState.status,
              headers: currentState.headers,
              ssr: currentState.ssr,
              path: currentState.path,
              fetchedAt: currentState.status === CwaResourceApiStatuses.SUCCESS ? currentState.fetchedAt : (new Date()).getTime(),
              iri: 'iri' in currentState ? currentState.iri : undefined,
              responseIri: 'responseIri' in currentState ? currentState.responseIri : undefined,
            }
          }
        }
      }
      resourcesState.new.byId = {}
      resourcesState.new.allIds = []
      resourcesState.current.currentIds = currentIds || []
      // do not clear mapping relating to 'current' as this will clear too early loading new pages
      // other methods keep publishable mapping in sync with the resources we have
    },
    clearResources(): void {
      resourcesState.current.byId = {}
      resourcesState.current.allIds = []
      resourcesState.current.currentIds = []
      // todo: test mapping clears
      resourcesState.current.publishableMapping = []
      resourcesState.current.positionsByComponent = {}
      resourcesState.current.componentGroupIds = []
      resourcesState.current.groupIrisByReference = {}
      resourcesState.new.byId = {}
      resourcesState.new.allIds = []
    },
    evictResources(iris: string[]): void {
      if (!iris.length) {
        return
      }
      const evictSet = new Set(iris)
      for (const iri of iris) {
        indexGroup(iri, resourcesState.current.byId[iri]?.data?.reference)
        delete resourcesState.current.byId[iri]
        clearPositionToComponentMapping(iri)
      }
      resourcesState.current.allIds = toRaw(resourcesState.current.allIds).filter(id => !evictSet.has(id))
      resourcesState.current.componentGroupIds = resourcesState.current.componentGroupIds.filter(id => !evictSet.has(id))
      resourcesState.current.publishableMapping = resourcesState.current.publishableMapping.filter(
        mapping => !evictSet.has(mapping.draftIri) && !evictSet.has(mapping.publishedIri),
      )
    },
    setResourceFetchStatus(event: SetResourceStatusEvent): void {
      const data = initResource({
        resourcesState,
        iri: event.iri,
        isCurrent: true,
      })
      if (event.isComplete) {
        data.apiState = {
          status: CwaResourceApiStatuses.SUCCESS,
          headers: event.headers,
          path: event.path,
          iri: event.iri,
          responseIri: event.responseIri,
          // todo: test we reset the ssr state and do not reuse from previous when resource loader re-fetches
          ssr: import.meta.server,
          fetchedAt: (new Date()).getTime(),
        }

        return
      }

      const newApiState: CwaResourceApiStateGeneral = {
        status: CwaResourceApiStatuses.IN_PROGRESS,
        ssr: import.meta.server,
        path: event.path,
      }
      if ('headers' in event) {
        newApiState.headers = event.headers
      }
      // if in progress, retain headers and final url from last success state
      if (data.apiState.status === CwaResourceApiStatuses.SUCCESS) {
        newApiState.headers = data.apiState.headers
        newApiState.ssr = data.apiState.ssr
      }
      else if (data.data && data.apiState.status === CwaResourceApiStatuses.IN_PROGRESS) {
        newApiState.headers = data.apiState.headers
      }
      data.apiState = newApiState
    },
    restoreResourceApiState({ iri, apiState }: RestoreResourceApiStateEvent): void {
      const resource = resourcesState.current.byId[iri]
      if (resource) {
        resource.apiState = apiState
      }
    },
    setFieldState({ iri, field, state }: SetFieldStateEvent): void {
      const resource = resourcesState.current.byId[iri]
      const next = resource && withFieldState(resource.fieldStates, field, state)
      if (resource && next !== resource.fieldStates) {
        resource.fieldStates = next
      }
    },
    async setResourceFetchError({ iri, error, isCurrent, showErrorPage, nuxtApp }: SetResourceFetchErrorEvent): Promise<void> {
      const data = initResource({
        resourcesState,
        iri,
        isCurrent: isCurrent === undefined ? true : isCurrent,
      })
      data.apiState = {
        status: CwaResourceApiStatuses.ERROR,
        error: error?.asObject,
        ssr: import.meta.server,
        fetchedAt: (new Date()).getTime(),
      }

      if (showErrorPage && error) {
        await nuxtApp.runWithContext(async () => {
          if (error?.setCookieHeaders && error.setCookieHeaders.length) {
            const parsedSetCookiesHeaders = parseCookie(error.setCookieHeaders)
            const currentSetCookieHeader = useResponseHeader('Set-Cookie')
            currentSetCookieHeader.value = parsedSetCookiesHeaders.map(function (cookie) {
              return stringifySetCookie(cookie as SetCookie)
            })
            if (useProcess().isServer && (error.statusCode === 401 || error.statusCode === 403) && clearsSentCookie(parsedSetCookiesHeaders, useRequestHeaders(['cookie']).cookie)) {
              const url = useRequestURL()
              await navigateTo(url.pathname + url.search, { redirectCode: 302 })
              return
            }
          }

          const apiUnreachable = isApiUnreachable(error)
          if (apiUnreachable && useProcess().isServer) {
            consola.error(`[CWA] The site's API did not respond. Tried: ${error.request}`)
          }
          const h3Error = createError({
            name: 'cwa-resource-error',
            statusCode: error.statusCode,
            statusMessage: error.statusMessage,
            message: error.statusMessage,
            cause: 'Resource store returned a bad status code on a primary fetch',
            data: apiUnreachable ? { apiUnreachable: true } : undefined,
          })
          consola.info(h3Error)
          // , message: error.message - when the error related to a primary fetch of a resource - it's a bit verbose for
          // users to see this on the error page - especially for the 404 endpoint
          showError(h3Error)
        })
      }
    },
    saveResource,
  }
}
