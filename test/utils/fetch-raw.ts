export function withRaw<T extends (path: string, options?: any) => unknown>(fetch: T, headersOf: (path: string) => Record<string, string> = () => ({})) {
  return Object.assign(fetch, {
    raw: async (path: string, options?: unknown) => ({ _data: await fetch(path, options), headers: new Headers(headersOf(path)) }),
  })
}
