// The withCollection plugin: a collection component's items and paging, reloaded when a listed query key changes.
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { useRoute } from 'vue-router'
import type { LocationQuery } from 'vue-router'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { useCwaResourceRoute } from '#cwa/composables/public/useCwaResourceRoute'
import { useCwaQueryBoundModel } from '#imports'
import type { CwaResourcePlugin } from './cwa-component'

export const withCollection = (): CwaResourcePlugin<{
  collectionItems: ComputedRef<CwaResource[] | undefined>
  isLoadingCollection: Ref<boolean>
  pageModel: Ref<number>
  totalPages: Ref<number>
  goToNextPage: () => void
  goToPreviousPage: () => void
  changePage: (page: number) => void
  resolveResourceLink: ReturnType<typeof useCwaResourceRoute>['getResourceRoute']
}> => {
  return (ctx) => {
    const { iri, resource, $cwa } = ctx

    const isLoadingCollection = ref(false)
    const fetchedCollectionItems = ref<CwaResource[]>()
    const loadCounter = ref(0)

    const route = useRoute()
    const { model: pageModel } = useCwaQueryBoundModel('page', { defaultValue: 1, asNumber: true })

    const collectionItems = computed<CwaResource[] | undefined>(() => {
      return fetchedCollectionItems.value || resource.value?.data?.collection?.['member']
    })

    const dataResourceIri = computed(() => {
      return resource.value?.data?.resourceIri
    })

    const totalPages = ref(1)

    function populateCollectionData(res?: { collection?: { member: CwaResource[], view: { last: string } } } & CwaResource) {
      if (res?.collection?.['member']) {
        fetchedCollectionItems.value = res.collection['member']
        const lastPagePath = res.collection['view']?.['last']
        if (!lastPagePath) {
          totalPages.value = 1
        }
        else {
          const urlParams = new URLSearchParams(lastPagePath.split('?')[1])
          const pageQueryParam = urlParams.get('page')
          totalPages.value = pageQueryParam ? (parseInt(pageQueryParam) || 1) : 1
        }
      }
    }

    async function reloadCollection() {
      if (!dataResourceIri.value) {
        return
      }
      const currentLoadCounter = ++loadCounter.value
      isLoadingCollection.value = true

      const { response } = $cwa.fetch({ path: iri.value })
      const { _data: res } = await response

      if (currentLoadCounter === loadCounter.value) {
        populateCollectionData(res)
        isLoadingCollection.value = false
      }
    }

    function goToNextPage() {
      if (pageModel.value >= totalPages.value) {
        return
      }
      changePage(pageModel.value + 1)
    }

    function goToPreviousPage() {
      if (!pageModel.value || pageModel.value <= 1) {
        return
      }
      changePage(pageModel.value - 1)
    }

    function changePage(newPageNumber: number) {
      pageModel.value = newPageNumber
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' })
    }

    if (route) {
      watch(() => route.query, async (newQuery, oldQuery) => {
        const queryParameters: string[] = resource.value?.data?._metadata?.collection?.queryParameters || []
        const listedQuery = (q: LocationQuery) => Object.fromEntries(Object.entries(q).filter(([key]) => queryParameters.includes(key)))
        const cleanPaginationFromQuery = (q: LocationQuery) => {
          const cleanQuery = { ...q }
          delete cleanQuery.perPage
          delete cleanQuery.page
          return cleanQuery
        }
        const listedOld = listedQuery(oldQuery)
        const listedNew = listedQuery(newQuery)
        if (JSON.stringify(cleanPaginationFromQuery(listedOld)) !== JSON.stringify(cleanPaginationFromQuery(listedNew))) {
          pageModel.value = 1
        }

        if (JSON.stringify(listedOld) === JSON.stringify(listedNew)) {
          return
        }
        await reloadCollection()
      })
    }

    populateCollectionData(resource.value?.data)

    watch(() => resource.value?.data, (newData) => {
      if (newData) {
        populateCollectionData(newData)
      }
    })

    const { getResourceRoute } = useCwaResourceRoute()

    return {
      collectionItems,
      isLoadingCollection,
      pageModel,
      totalPages,
      goToNextPage,
      goToPreviousPage,
      changePage,
      resolveResourceLink: getResourceRoute,
    }
  }
}
