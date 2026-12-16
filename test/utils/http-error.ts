// Builds the error ofetch throws for a refused request, or for no answer when there is no status.
import { createFetchError, type FetchError } from 'ofetch'

export interface HttpErrorOptions {
  headers?: Record<string, string>
  statusText?: string
  request?: string
  method?: string
}

export function httpError(statusCode?: number, data?: unknown, { headers = {}, statusText = '', request = '/', method = 'GET' }: HttpErrorOptions = {}): FetchError {
  return createFetchError({
    request,
    options: { method },
    response: statusCode === undefined
      ? undefined
      : { status: statusCode, statusText, _data: data, headers: new Headers(headers) } as unknown as Response,
  } as Parameters<typeof createFetchError>[0])
}
