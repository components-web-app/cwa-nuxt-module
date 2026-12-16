// Decides whether a component type may be added to a group with a given allowed list.
import type { ApiDocumentationComponentMetadata } from '#cwa/api/api-documentation'

export function isComponentAllowedInGroup(
  meta: Pick<ApiDocumentationComponentMetadata, 'endpoint' | 'explicitAllowOnly'>,
  normalizedAllowed: string[] | null | undefined,
): boolean {
  if (normalizedAllowed) {
    return normalizedAllowed.includes(meta.endpoint)
  }
  return !meta.explicitAllowOnly
}
