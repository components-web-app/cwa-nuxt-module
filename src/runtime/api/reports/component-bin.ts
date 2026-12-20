// Lists the bin, puts component placements in and out of it, and reads its refusals.
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import type { ComponentUsagePage } from '#cwa/admin/components/component-usage'

export interface BinEntry {
  position: string
  component: string | null
  componentType: string | null
  label: string | null
  deletedBy: { '@id': string | null, 'username': string | null } | null
  deletedAt: string
  removedAt: string | null
  originalPlaceExists: boolean
  layout: { iri: string, reference: string } | null
  renderedOn: ComponentUsagePage[]
  renderedOnCount: number
}

export interface BinPage {
  totalItems: number
  itemsPerPage: number
  page: number
  entries: BinEntry[]
}

export interface BinRefusal {
  reason?: string
  detail?: string
  status?: number
}

type BinApi = Pick<Cwa, 'cwaFetch'>

const PATH = '/_/component_bin'
const TIMEOUT = 15000

export async function readBin($cwa: BinApi, page = 1) {
  const answer = await $cwa.cwaFetch.fetch<BinPage>(PATH, { query: page > 1 ? { page: String(page) } : {}, timeout: TIMEOUT, cache: 'no-store' })
  if (!answer || !Array.isArray(answer.entries) || typeof answer.totalItems !== 'number') {
    throw new Error('The API did not answer with the bin')
  }
  return answer
}

async function write($cwa: BinApi, path: string, method: 'POST' | 'DELETE') {
  await $cwa.cwaFetch.fetch(path, { method, retry: 0, timeout: TIMEOUT })
}

export const binPosition = ($cwa: BinApi, position: string) => write($cwa, `${position}/bin`, 'POST')

export const restorePosition = ($cwa: BinApi, position: string) => write($cwa, `${position}/restore`, 'POST')

export const deletePosition = ($cwa: BinApi, position: string) => write($cwa, position, 'DELETE')

export function binRefusal(error: unknown): BinRefusal {
  const { statusCode, data } = (error ?? {}) as FetchError
  return {
    status: statusCode,
    reason: typeof data?.reason === 'string' ? data.reason : undefined,
    detail: typeof data?.detail === 'string' && data.detail ? data.detail : undefined,
  }
}
