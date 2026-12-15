// Builds JSON POST options and step-up proof bodies for requests.
export function proofBody<T extends { password?: string }>({ password, ...proof }: T): Record<string, unknown> {
  const body: Record<string, unknown> = password ? { password } : {}
  for (const [key, value] of Object.entries(proof)) {
    if (value !== undefined) {
      body[key] = value
    }
  }
  return body
}

export function jsonPost(body: Record<string, unknown> | undefined, timeout: number) {
  return {
    method: 'POST' as const,
    headers: { 'content-type': 'application/json' },
    body: body ?? {},
    retry: 0 as const,
    timeout,
  }
}
