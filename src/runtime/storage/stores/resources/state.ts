// State of the resources store: every stored resource with its API and field save states, and their indexes.
import { reactive, ref } from 'vue'
import type { Ref } from 'vue'
import type { CwaResourceErrorObject } from '../../../errors/cwa-resource-error'
import type { CwaFetchRequestHeaders } from '../../../api/fetcher/fetcher'
import type { CwaResource } from '../../../resources/resource-utils'

export const NEW_RESOURCE_IRI = '__new__'

export function isNewResource(iri: string | undefined) {
  return iri === NEW_RESOURCE_IRI
}

export enum CwaResourceApiStatuses {
  ERROR = -1,
  IN_PROGRESS = 0,
  SUCCESS = 1,
}

interface SsrApiState {
  ssr?: boolean
  path?: string
}

export interface CwaResourceApiStateGeneral extends SsrApiState {
  status: CwaResourceApiStatuses.IN_PROGRESS | undefined
  headers?: CwaFetchRequestHeaders
}

export interface CwaResourceApiStateError extends SsrApiState {
  status: CwaResourceApiStatuses.ERROR
  error?: CwaResourceErrorObject
  fetchedAt: number
}

export interface CwaResourceApiStateSuccess extends SsrApiState {
  status: CwaResourceApiStatuses.SUCCESS
  headers: CwaFetchRequestHeaders
  fetchedAt: number
  iri?: string
  responseIri?: string
}

export declare type CwaResourceApiState = CwaResourceApiStateGeneral | CwaResourceApiStateError | CwaResourceApiStateSuccess

export interface CwaFieldState {
  status: 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict'
  waiting: boolean
  slow: boolean
  savedAt?: number
  error?: { kind: 'network' | 'server' | 'violation' | 'precondition' | 'invalid', message: string, status?: number }
  held?: { user?: { id: string, name: string }, value: unknown }
}

export interface CwaCurrentResourceInterface {
  data?: CwaResource
  apiState: CwaResourceApiState
  fieldStates?: { [field: string]: CwaFieldState }
}

interface PublishableMapping {
  draftIri: string
  publishedIri: string
}

export interface CwaResourcesStateInterface {
  current: {
    byId: {
      [key: string]: CwaCurrentResourceInterface
    }
    allIds: Array<string>
    currentIds: Array<string>
    publishableMapping: Array<PublishableMapping>
    positionsByComponent: { [componentIri: string]: string[] }
    componentGroupIds: Array<string>
    groupIrisByReference: { [reference: string]: string[] }
  }
  new: {
    byId: {
      [key: string]: {
        resource: any
        path?: string
      }
    }
    allIds: Array<string>
  }
  adding: Ref<undefined | {
    resource: string
    position?: string
  }>
}

export default function (): CwaResourcesStateInterface {
  return {
    current: reactive({
      byId: {},
      allIds: [],
      currentIds: [],
      publishableMapping: [],
      positionsByComponent: {},
      componentGroupIds: [],
      groupIrisByReference: {},
    }),
    new: reactive({
      byId: {},
      allIds: [],
    }),
    adding: ref(undefined),
  }
}
