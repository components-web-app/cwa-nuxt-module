import { onMounted, ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import type { CwaApiDocumentationDataInterface, PageDataMetadataResource } from '#cwa/storage/stores/api-documentation/state'
import { pageDataTypes } from '#cwa/admin/pages/page-data-types'
import { pageDataNames } from '#cwa/admin/pages/page-data-names'
import { capitalise } from '#cwa/utils/text'

export const useDataList = () => {
  const $cwa = useCwa()
  const dataTypes = ref<PageDataMetadataResource[]>([])
  const isLoadingDataTypes = ref(true)
  const docs = ref<CwaApiDocumentationDataInterface>()

  function fqcnToEntrypointKey(fqcn: string) {
    // e.g. App\\Entity\\BlogArticleData -> blogArticleData
    const className = fqcn.split('\\').pop()
    if (!className) {
      return
    }
    return className.charAt(0).toLowerCase() + className.slice(1)
  }

  function displayPageDataClassName(cls: string) {
    return capitalise(pageDataNames(cls, docs.value).plural)
  }

  onMounted(async () => {
    if (!$cwa.auth.user?.['@id']) {
      return
    }
    isLoadingDataTypes.value = true
    // need to fetch a resource to get the docs from link header if not set - user should always be there as we are logged in
    await $cwa.fetchResource({
      path: $cwa.auth.user?.['@id'],
    })
    docs.value = await $cwa.getApiDocumentation()
    dataTypes.value = pageDataTypes(docs.value)
    isLoadingDataTypes.value = false
  })

  return {
    displayPageDataClassName,
    dataTypes,
    fqcnToEntrypointKey,
    isLoadingDataTypes,
  }
}
