// The error type for a failed resource fetch, and a wrapper that builds one from any thrown error.
export interface CwaResourceErrorObject {
  message?: string
  statusCode?: number
  statusMessage?: string
  statusText?: string
  request?: string
  primaryMessage: string
  setCookieHeaders?: string[]
}

export class CwaResourceError extends Error {
  override name = 'CwaResourceError' as const
  statusCode?: number
  statusMessage?: string
  statusText?: string
  request?: string
  primaryMessage?: string
  setCookieHeaders?: string[]
  asObject?: CwaResourceErrorObject
}

export function createCwaResourceError(error: any) {
  let message = error?.message
  if (!message || message === '') {
    message = 'An unknown error occurred'
  }
  const cwaResourceError = new CwaResourceError(message)
  Object.defineProperty(cwaResourceError, 'statusCode', {
    get(): number | undefined {
      return error?.statusCode
    },
  })
  Object.defineProperty(cwaResourceError, 'statusMessage', {
    get(): string | undefined {
      return error?.statusMessage
    },
  })
  Object.defineProperty(cwaResourceError, 'statusText', {
    get(): string | undefined {
      return error?.statusText
    },
  })
  Object.defineProperty(cwaResourceError, 'request', {
    get(): string | undefined {
      return error?.request ? error.request.toString() : undefined
    },
  })
  Object.defineProperty(cwaResourceError, 'primaryMessage', {
    get(): string {
      return error?.statusText || error?.statusMessage || message
    },
  })

  Object.defineProperty(cwaResourceError, 'setCookieHeaders', {
    get(): string[] {
      return error?.response?.headers.getSetCookie()
    },
  })

  Object.defineProperty(cwaResourceError, 'asObject', {
    get(): CwaResourceErrorObject {
      return {
        message: this.message,
        statusCode: this.statusCode,
        statusMessage: this.statusMessage,
        statusText: this.statusText,
        primaryMessage: this.primaryMessage,
        request: this.request,
        setCookieHeaders: this.setCookieHeaders,
      }
    },
  })
  return cwaResourceError
}
