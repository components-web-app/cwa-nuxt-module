// Requests a personal data export and words its refusals.
import type Cwa from '#cwa/cwa'
import type { CwaConfirmFactor } from '#cwa/types/confirm'
import type { SavedFile } from '#cwa/utils/save-file'
import { userIdOf } from './two-factor'
import { jsonPost, proofBody } from './json-post'
import { downloadName, downloadRefusal } from './download-file'

export interface PersonalDataProof {
  password: string
  twoFactorCode?: CwaConfirmFactor
}

export interface PersonalDataExportFile extends SavedFile {
  truncated: string[]
}

const TIMEOUT = 60000
const TRUNCATED_LISTS: Record<string, string> = { sessions: 'sessions', auditLog: 'security log', changeHistory: 'change history' }

function exportPath(userIri?: string) {
  return userIri ? `/users/${encodeURIComponent(userIdOf(userIri))}/export` : '/me/export'
}

export function exportFileName(disposition: string | null | undefined, now: Date) {
  return downloadName(disposition, day => `cwa-data-${day}.json`, now)
}

export function truncatedLists(data: unknown) {
  const truncated = (data as { truncated?: Record<string, unknown> } | null | undefined)?.truncated
  if (!truncated || typeof truncated !== 'object') {
    return []
  }
  return Object.keys(TRUNCATED_LISTS).filter(key => truncated[key] === true).map(key => TRUNCATED_LISTS[key]!)
}

export function truncatedMessage(lists: string[]) {
  const last = lists.at(-1)
  const named = lists.length > 1 ? `${lists.slice(0, -1).join(', ')} and ${last}` : last
  return `The file holds only the latest 10,000 entries of the ${named}.`
}

export async function requestPersonalDataExport($cwa: Pick<Cwa, 'cwaFetch'>, proof: PersonalDataProof, userIri?: string, now = new Date()): Promise<PersonalDataExportFile> {
  const response = await $cwa.cwaFetch.fetch.raw<unknown>(exportPath(userIri), jsonPost(proofBody(proof), TIMEOUT))
  const data = response._data
  return {
    name: exportFileName(response.headers.get('content-disposition'), now),
    content: `${JSON.stringify(data, null, 2)}\n`,
    type: 'application/json;charset=utf-8',
    truncated: truncatedLists(data),
  }
}

export function exportRefusal(error: unknown) {
  const caught = error as { statusCode?: number, data?: { reason?: unknown } }
  if (caught?.statusCode === 403 && caught.data?.reason === 'user_admin_required') {
    return 'Only a user admin can download another user\'s data.'
  }
  if (caught?.statusCode === 403 && caught.data?.reason === 'cannot_manage_user') {
    return 'You can\'t manage this user, so you can\'t download their data.'
  }
  if (caught?.statusCode === 404) {
    return 'This user wasn\'t found. They may have been deleted.'
  }
  return downloadRefusal(error)
}
