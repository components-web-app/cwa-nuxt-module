// Actions of the error store: turning a failed request into a worded error, and clearing errors.
import type { FetchError } from 'ofetch'
import type { ApiResourceEvent } from '../../../resources/resources-manager'
import type { CwaErrorEvent, CwaErrorStateInterface } from './state'
import { ErrorType } from './state'

export interface CwaErrorActionsInterface {
  error(event: ApiResourceEvent, error: FetchError): void
  manual (error: CwaErrorEvent): void
  clear(): void
  removeById(id: number): void
  removeByEndpoint(endpoint: string): void
}

function getErrorType(type: string | undefined): ErrorType {
  const typeKey = type?.includes('/') ? (type.split('/').pop() ?? type) : type
  switch (typeKey) {
    case 'Error':
      return ErrorType.SERVER
    case 'TypeError':
      return ErrorType.NETWORK
    case 'ConstraintViolationList':
    case 'ConstraintViolation':
      return ErrorType.VALIDATION
    default:
      return ErrorType.UNKNOWN
  }
}

const PUBLISH_REFUSALS: Record<string, string> = {
  publish_permission_live_change: 'This would change the live site straight away.',
  publish_permission_publish: 'This would publish or schedule it.',
  publish_permission_published_version: 'This would change the published version.',
  publish_permission_new_draft_only: 'Only a new draft can be added here.',
  publish_permission_empty_group: 'A new group has to start empty.',
  publish_permission_other_position: 'This position already holds another component.',
  publish_permission_other_group: 'This component group belongs to something else.',
  publish_permission_scheduled: 'This is scheduled to be published.',
}

export function publishRefusal(reason: unknown) {
  if (reason === 'publish_permission_delete') {
    return 'This is published or scheduled. Someone who can publish needs to delete it.'
  }
  const said = typeof reason === 'string' ? PUBLISH_REFUSALS[reason] : undefined
  return said && `${said} Someone who can publish needs to do this.`
}

export default function (errorState: CwaErrorStateInterface): CwaErrorActionsInterface {
  return {
    error(event: ApiResourceEvent, error: FetchError) {
      const id = new Date().getTime()
      const err: Partial<CwaErrorEvent> = { event, timestamp: id }

      if (error.statusCode === 412) {
        err.type = ErrorType.SERVER
        err.detail = 'Someone else saved this first, so your change was not saved. Reload to see their version.'
      }
      else if (error.cause) {
        err.type = getErrorType(error.cause.constructor.name)
        err.detail = (error.cause as Error).message
      }
      else {
        const detail = (error.statusCode === 403 && publishRefusal(error.data?.reason)) || error.data?.['detail'] || error.data?.['description']
        if (detail) {
          err.type = getErrorType(error.data['@type'] || error.data['type'])
          err.detail = detail
          err.violations = error.data.violations?.map((e: any) => ({ property: e.propertyPath, message: e.message, code: e.code }))
        }
        else {
          err.type = ErrorType.SERVER
          err.detail = error.data
        }
      }

      if (err.type === ErrorType.SERVER || err.type === ErrorType.VALIDATION || err.type === ErrorType.UNKNOWN) {
        err.statusCode = error.statusCode
      }

      errorState.byId[id] = err as CwaErrorEvent
      errorState.allIds.push(id)
      errorState.allEndpoints.set(event.endpoint, id)
    },
    manual(error: CwaErrorEvent) {
      const id = error.timestamp
      errorState.byId[id] = error
      errorState.allIds.push(id)
      errorState.allEndpoints.set('unset', id)
    },
    clear() {
      errorState.allIds = []
      errorState.allEndpoints.clear()
      errorState.byId = {}
    },
    removeById(id: number) {
      const err = errorState.byId[id]
      if (!err) {
        return
      }

      delete errorState.byId[id]
      errorState.allIds.splice(errorState.allIds.indexOf(id), 1)
      const endpoint = err.event?.endpoint || 'local'
      if (errorState.allEndpoints.get(endpoint) === id) {
        errorState.allEndpoints.delete(endpoint)
      }
    },
    removeByEndpoint(endpoint: string) {
      if (!errorState.allEndpoints.has(endpoint)) {
        return
      }

      const id = errorState.allEndpoints.get(endpoint)

      id && this.removeById(id)
    },
  }
}
