// Lists the API's concrete page data types and their entrypoint keys.
import type { CwaApiDocumentationDataInterface, PageDataMetadataResource } from '../../storage/stores/api-documentation/state'

export function pageDataTypes(docs: CwaApiDocumentationDataInterface | undefined): PageDataMetadataResource[] {
  return docs?.pageDataMetadata?.member?.filter(data => !data.resourceClass.endsWith('\\AbstractPageData')) ?? []
}

export function pageDataEntrypointKey({ resourceClass }: PageDataMetadataResource) {
  const className = resourceClass.split('\\').pop() ?? ''
  return className.charAt(0).toLowerCase() + className.slice(1)
}
