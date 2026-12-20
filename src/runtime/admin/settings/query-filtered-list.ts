// A paged list whose filters and search live in the URL query, with Retry and a request-id guard.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'

const SEARCH_DELAY = 250

export interface FilteredListPage {
  totalItems: number
  itemsPerPage: number
  entries: unknown[]
}

export type FilteredListRefusal<U> = { unavailable: U } | { failed: string, clearable?: boolean }

export function queryValue(query: LocationQuery, key: string) {
  const value = query[key]
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' && first.trim() ? first : undefined
}

export function queryValues(query: LocationQuery, key: string) {
  return [query[key] ?? []].flat().filter((value): value is string => !!value?.trim())
}

export function useQuerySearch(q: () => string | undefined, setQuery: (patch: { q: string | undefined }) => unknown) {
  const search = ref<string | null | undefined>(q() ?? '')
  const typed = () => search.value?.trim() || undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(search, () => {
    clearTimeout(timer)
    timer = setTimeout(() => typed() !== q() && setQuery({ q: typed() }), SEARCH_DELAY)
  })
  watch(q, now => typed() !== now && (search.value = now ?? ''))
  onBeforeUnmount(() => clearTimeout(timer))
  return search
}

export function useQueryFilteredList<K extends string, F extends Partial<Record<K, string | string[]>> & { from?: string, to?: string }, P extends FilteredListPage, U>(options: {
  keys: readonly K[]
  filters: (query: LocationQuery) => F
  read: (filters: F & { page: number }) => Promise<P>
  refused: (error: unknown) => FilteredListRefusal<U>
}) {
  const router = useRouter()
  const route = router.currentRoute

  const data = shallowRef<P>()
  const loading = ref(false)
  const failed = ref<string>()
  const clearable = ref(false)
  const unavailable = ref<U>()
  let requestId = 0

  const filters = computed<F & { page: number }>(() => {
    const query = route.value.query
    const page = Number(queryValue(query, 'page'))
    return { ...options.filters(query), page: Number.isInteger(page) && page > 1 ? page : 1 }
  })

  const filtered = computed(() => options.keys.some(key => !!filters.value[key]))

  type QueryPatch = Partial<Record<K | 'page', string | string[] | undefined>>

  function setQuery(patch: QueryPatch) {
    const query: LocationQueryRaw = { ...route.value.query }
    const resetPage = !('page' in patch)
    for (const [key, value] of Object.entries<string | string[] | undefined>({ ...patch, ...(resetPage ? { page: undefined } : {}) })) {
      if (value?.length) {
        query[key] = Array.isArray(value) && value.length === 1 ? value[0] : value
      }
      else {
        delete query[key]
      }
    }
    return router.replace({ path: route.value.path, hash: route.value.hash, query })
  }

  function clearFilters() {
    return setQuery(Object.fromEntries(options.keys.map(key => [key, undefined])) as QueryPatch)
  }

  const page = computed({
    get: () => filters.value.page,
    set: (value: number) => {
      setQuery({ page: value > 1 ? String(value) : undefined } as QueryPatch)
    },
  })

  const days = computed({
    get: () => filters.value.from && filters.value.to ? [filters.value.from, filters.value.to] as [string, string] : null,
    set: (value: [string, string] | null | undefined) => {
      setQuery({ from: value?.[0], to: value?.[1] } as QueryPatch)
    },
  })

  async function load() {
    const thisRequest = ++requestId
    loading.value = true
    try {
      const read = await options.read(filters.value)
      if (thisRequest !== requestId) {
        return
      }
      const lastPage = Math.ceil(read.totalItems / Math.max(1, read.itemsPerPage))
      if (!read.entries.length && lastPage > 0 && lastPage < filters.value.page) {
        await setQuery({ page: lastPage > 1 ? String(lastPage) : undefined } as QueryPatch)
        return
      }
      data.value = read
      failed.value = undefined
      clearable.value = false
      unavailable.value = undefined
    }
    catch (error) {
      if (thisRequest !== requestId) {
        return
      }
      const refusal = options.refused(error)
      if ('unavailable' in refusal) {
        unavailable.value = refusal.unavailable
        data.value = undefined
        return
      }
      failed.value = refusal.failed
      clearable.value = !!refusal.clearable
    }
    finally {
      thisRequest === requestId && (loading.value = false)
    }
  }

  watch(() => JSON.stringify(filters.value), load)
  onMounted(load)

  return { route, filters, filtered, setQuery, clearFilters, page, days, data, loading, failed, clearable, unavailable, load }
}
