// Requests the security log's CSV export after the step-up and words its refusals.
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import type { CwaConfirmFactor } from '#cwa/types/confirm'
import { downloadName, downloadRefusal } from '#cwa/api/auth/download-file'
import { jsonPost, proofBody } from '#cwa/api/auth/json-post'
import { AUDIT_LOG_PATH, auditLogQuery, auditLogRefusal } from './audit-log'
import type { AuditLogFilters } from './audit-log'
import { refusedFilterWords } from '#cwa/admin/settings/audit-log-filters'

export const MOST_EXPORTED = 10000

const TIMEOUT = 60000

async function readRefusal(error: unknown) {
  const response = (error as FetchError | undefined)?.response
  if (response?._data instanceof Blob) {
    response._data = await response._data.text().then(text => JSON.parse(text)).catch(() => undefined)
  }
}

export async function requestAuditLogExport($cwa: Pick<Cwa, 'cwaFetch'>, filters: AuditLogFilters, proof: { password: string, twoFactorCode?: CwaConfirmFactor }, now = new Date()) {
  const { page: _page, upTo: _upTo, ...chosen } = filters
  try {
    const response = await $cwa.cwaFetch.fetch.raw<Blob, 'blob'>(`${AUDIT_LOG_PATH}/export`, { ...jsonPost(proofBody(proof), TIMEOUT), query: auditLogQuery(chosen), responseType: 'blob' })
    return {
      name: downloadName(response.headers.get('content-disposition'), day => `security-log-${day}.csv`, now),
      content: response._data!,
      type: 'text/csv;charset=utf-8',
    }
  }
  catch (error) {
    await readRefusal(error)
    throw error
  }
}

export function auditLogExportRefusal(error: unknown) {
  const refusal = auditLogRefusal(error)
  if (refusal.kind === 'bad-filter') {
    return refusedFilterWords(refusal.filter)
  }
  if (refusal.kind === 'forbidden' && !(error as FetchError).data?.reason) {
    return 'Only a user admin can export the security log.'
  }
  return downloadRefusal(error)
}
