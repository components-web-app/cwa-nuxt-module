// An admin list's order: read from the URL, changed by its column headers or the phone sort menu.
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQuery } from 'vue-router'
import type { ListColumn } from './ListContent.vue'

export type ListSortDirection = 'asc' | 'desc'
export type ListOrder = Record<string, ListSortDirection>

export interface ListSort {
  property: string
  direction: ListSortDirection
}

const OWN_ORDER = 'default'

const ORDER_KEY = /^order(?:\[(.+)\])?$/

const words: Record<ListSortDirection, 'ascending' | 'descending'> = { asc: 'ascending', desc: 'descending' }

function sortOf(order?: ListOrder): ListSort | undefined {
  const [first] = Object.entries(order ?? {})
  return first && { property: first[0], direction: first[1] }
}

function isSameSort(one?: ListSort, other?: ListSort) {
  return one?.property === other?.property && one?.direction === other?.direction
}

export function sortableFields(collection?: Record<string, any>): string[] {
  const mapping: { variable?: string }[] = collection?.search?.mapping ?? []
  return mapping.flatMap(({ variable }) => ORDER_KEY.exec(variable ?? '')?.[1] ?? [])
}

export function nextSort(property: string, current?: ListSort, own?: ListSort): ListSort | undefined {
  if (current?.property !== property) {
    return { property, direction: 'asc' }
  }
  if (current.direction === 'asc') {
    return { property, direction: 'desc' }
  }
  return isSameSort(current, own) ? { property, direction: 'asc' } : undefined
}

export function useListSort(columns: () => ListColumn[], defaultOrder: () => ListOrder | undefined, fields: () => string[] | undefined) {
  const route = useRoute()
  const router = useRouter()

  const own = computed(() => sortOf(defaultOrder()))

  const chosen = computed<ListSort | undefined>(() => {
    for (const [key, value] of Object.entries(route.query)) {
      const property = ORDER_KEY.exec(key)?.[1]
      if (property && (value === 'asc' || value === 'desc')) {
        return { property, direction: value }
      }
    }
    return undefined
  })

  const current = computed(() => chosen.value ?? own.value)
  const sorted = computed(() => !!chosen.value && !isSameSort(chosen.value, own.value))
  function canSort(column: ListColumn) {
    const known = fields()
    return !!column.sort && (!known || known.includes(column.sort))
  }

  const sortable = computed(() => columns().filter(canSort))

  function apply(sort?: ListSort) {
    const query = Object.fromEntries(Object.entries(route.query).filter(([key]) => key !== 'page' && !ORDER_KEY.test(key)))
    if (sort && !isSameSort(sort, own.value)) {
      query[`order[${sort.property}]`] = sort.direction
    }
    return router.replace({ query })
  }

  function withOrder(query: LocationQuery): LocationQuery {
    return own.value && !chosen.value ? { ...query, [`order[${own.value.property}]`]: own.value.direction } : query
  }

  function toggle(property: string) {
    return apply(nextSort(property, current.value, own.value))
  }

  function ariaSort(column: ListColumn) {
    const sort = current.value
    return sort && canSort(column) && column.sort === sort.property ? words[sort.direction] : undefined
  }

  const description = computed(() => {
    const column = sortable.value.find(candidate => candidate.sort === current.value?.property)
    return column && `sorted by ${column.label}, ${words[current.value!.direction]}`
  })

  const options = computed(() => {
    const all = sortable.value.flatMap(column => (['asc', 'desc'] as const).map(direction => ({
      label: `${column.label}, ${words[direction]}`,
      value: `${column.sort}:${direction}`,
    })))
    return sortable.value.some(column => column.sort === own.value?.property) ? all : [{ label: 'Default order', value: OWN_ORDER }, ...all]
  })

  const option = computed({
    get: () => {
      const value = current.value && `${current.value.property}:${current.value.direction}`
      return options.value.find(candidate => candidate.value === value)?.value ?? OWN_ORDER
    },
    set: (value: string | null | undefined) => {
      const [property, direction] = (value ?? OWN_ORDER).split(':')
      apply(property && direction ? { property, direction: direction as ListSortDirection } : undefined)
    },
  })

  return { ariaSort, canSort, description, option, options, sorted, toggle, withOrder }
}
