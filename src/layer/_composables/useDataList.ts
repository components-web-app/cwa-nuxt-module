import { onMounted, ref } from 'vue'
import { pageDataConfig } from '#build/cwa-page-data'
import { useCwa } from '#cwa/composables/cwa'
import type { PageDataMetadataResource } from '#cwa/storage/stores/api-documentation/state'
import { pageDataTypes } from '#cwa/admin/page-data-types'

export const useDataList = () => {
  const $cwa = useCwa()
  const dataTypes = ref<PageDataMetadataResource[]>([])
  const isLoadingDataTypes = ref(true)

  function fqcnToEntrypointKey(fqcn: string) {
    // e.g. App\\Entity\\BlogArticleData -> blogArticleData
    const className = fqcn.split('\\').pop()
    if (!className) {
      return
    }
    return className.charAt(0).toLowerCase() + className.slice(1)
  }

  function displayPageDataClassName(cls: string) {
    const clsName = cls.split('\\').pop()
    const configName = clsName ? pageDataConfig[clsName]?.name : undefined
    return configName || clsName || cls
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
    dataTypes.value = pageDataTypes(await $cwa.getApiDocumentation())
    isLoadingDataTypes.value = false
  })

  return {
    displayPageDataClassName,
    dataTypes,
    fqcnToEntrypointKey,
    isLoadingDataTypes,
  }
}
