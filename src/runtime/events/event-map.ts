// The names, modes and payloads of every CWA event, and the content actions wrappers can surround.
import type { CwaUser } from '#cwa/storage/stores/auth/state'
import type { CwaResource } from '#cwa/resources/resource-utils'

export type CwaSignInMethod = 'password' | { provider: string, name: string }

export interface RemoteUser {
  id: string
  name?: string
  isSelf: boolean
}

export interface RemoteChangeEvent {
  resource: CwaResource
  user?: RemoteUser
  changedFields: string[]
  accept: () => void
}

export interface RemoteRemoval {
  iri: string
  kind: 'draft' | 'component'
  published: boolean
  liveIri?: string
  unsavedMoved?: Promise<boolean>
}

export type CwaEventMode = 'told' | 'handled'

export type CwaApiFailureKind = 'network' | 'timeout' | 'server' | 'violation' | 'invalid' | 'precondition'

export interface CwaApiRequestFailure {
  method: string
  iri?: string
  path: string
  primary?: boolean
  kind: CwaApiFailureKind
  status?: number
  retryable: boolean
  message: string
  body?: unknown
}

export interface CwaApiRequestSuccess {
  method: string
  iri?: string
  path: string
  status: number
  resource?: unknown
}

export type CwaRestoreSource = 'trash' | 'history'

export type CwaAction
  = | { name: 'add', iri: string, targetIri: string }
    | { name: 'publish', iri: string, targetIri: string, at?: string }
    | { name: 'delete', iri: string, targetIri: string, recoverable: boolean }
    | { name: 'restore', iri: string, targetIri: string, from: CwaRestoreSource }

export type CwaActionName = CwaAction['name']

export interface CwaEventMap {
  'cwa:auth:signed-in': { payload: { user: CwaUser, method: CwaSignInMethod } }
  'cwa:auth:signed-out': { payload: undefined }
  'cwa:auth:session:ended': { payload: undefined }
  'cwa:auth:session:unauthorized': { payload: undefined }
  'cwa:auth:2fa:setup-required': { payload: undefined }
  'cwa:api:request:failed': { payload: CwaApiRequestFailure, answer: { response: unknown } }
  'cwa:api:request:succeeded': { payload: CwaApiRequestSuccess }
  'cwa:resource:added': { payload: { iri: string, targetIri: string } }
  'cwa:resource:published': { payload: { iri: string, targetIri: string, at?: string } }
  'cwa:resource:deleted': { payload: { iri: string, targetIri: string, recoverable: boolean } }
  'cwa:resource:restored': { payload: { iri: string, targetIri: string, from: CwaRestoreSource } }
  'cwa:form:submitted': { payload: { iri: string, formName: string, success: boolean, status?: number } }
  'cwa:admin:component:mounted': { payload: { iri: string, manageable: boolean } }
  'cwa:admin:component:updated': { payload: { iri: string } }
  'cwa:mercure:discovered': { payload: { link: string, answeredBy: string } }
  'cwa:mercure:received': { payload: { message: CwaResource & { '@type'?: string } }, answer: true }
  'cwa:remote:changed': { payload: RemoteChangeEvent }
  'cwa:remote:removed': { payload: RemoteRemoval, answer: () => Promise<void> }
}

export type CwaEventName = keyof CwaEventMap

export const CWA_EVENTS = {
  'cwa:auth:signed-in': 'told',
  'cwa:auth:signed-out': 'told',
  'cwa:auth:session:ended': 'told',
  'cwa:auth:session:unauthorized': 'told',
  'cwa:auth:2fa:setup-required': 'told',
  'cwa:api:request:failed': 'handled',
  'cwa:api:request:succeeded': 'told',
  'cwa:resource:added': 'told',
  'cwa:resource:published': 'told',
  'cwa:resource:deleted': 'told',
  'cwa:resource:restored': 'told',
  'cwa:form:submitted': 'told',
  'cwa:admin:component:mounted': 'told',
  'cwa:admin:component:updated': 'told',
  'cwa:mercure:discovered': 'told',
  'cwa:mercure:received': 'handled',
  'cwa:remote:changed': 'told',
  'cwa:remote:removed': 'handled',
} as const satisfies Record<CwaEventName, CwaEventMode>
