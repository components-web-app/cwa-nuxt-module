// The orphan reports' View step: loads a resource to show it, with a fallback to its published version.
import { useCwa } from '#cwa/composables/cwa'
import { orphanedResourceEndpoint } from '#cwa/api/reports/orphaned-resources'
import { isNotFound, statusLabel } from './useOrphanReport'

export interface ViewableRow {
  iri: string
  viewOpen: boolean
  viewLoading: boolean
  viewData?: unknown
  viewError?: string
}

export function useOrphanView() {
  const $cwa = useCwa()

  async function fetchData(path: string) {
    const { response } = $cwa.fetch({ path, noQuery: true })
    const { _data: data } = await response
    return data
  }

  async function fetchViewData(iri: string) {
    const endpoint = orphanedResourceEndpoint(iri)
    try {
      return await fetchData(endpoint)
    }
    catch (error) {
      if (endpoint === iri || !isNotFound(error)) {
        throw error
      }
      return await fetchData(iri)
    }
  }

  async function toggleView(row: ViewableRow) {
    row.viewOpen = !row.viewOpen
    if (!row.viewOpen || row.viewData !== undefined || row.viewLoading) {
      return
    }
    row.viewLoading = true
    row.viewError = undefined
    try {
      row.viewData = await fetchViewData(row.iri)
    }
    catch (error) {
      row.viewError = `The resource could not be loaded (${statusLabel(error)}).`
    }
    finally {
      row.viewLoading = false
    }
  }

  return { toggleView }
}
