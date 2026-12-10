import type Cwa from '#cwa/cwa'
import type { CwaConfirmFactor } from '#cwa/composables/cwa-confirm'
import { twoFactorRefusal, userIdOf } from './two-factor'

export interface PersonalDataProof {
  password: string
  twoFactorCode?: CwaConfirmFactor
}

export interface PersonalDataExportFile {
  name: string
  text: string
  truncated: string[]
}

const TIMEOUT = 60000
const TRUNCATED_LISTS: Record<string, string> = { sessions: 'sessions', auditLog: 'security log', changeHistory: 'change history' }

function exportPath(userIri?: string) {
  return userIri ? `/users/${encodeURIComponent(userIdOf(userIri))}/export` : '/me/export'
}

export function proofBody({ password, twoFactorCode }: PersonalDataProof) {
  return {
    ...(password ? { password } : {}),
    ...(twoFactorCode === undefined ? {} : { twoFactorCode }),
  }
}

function localDate(now: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function decodedName(encoded: string) {
  try {
    return decodeURIComponent(encoded)
  }
  catch {
    return undefined
  }
}

function dispositionName(disposition: string | null | undefined) {
  if (!disposition) {
    return undefined
  }
  const encoded = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition)?.[1]
  const decoded = encoded ? decodedName(encoded.trim()) : undefined
  if (decoded) {
    return decoded
  }
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]+))/.exec(disposition)
  return plain?.[1]?.replace(/\\(.)/g, '$1') ?? plain?.[2]
}

export function exportFileName(disposition: string | null | undefined, now: Date) {
  const name = dispositionName(disposition)?.split(/[/\\]/).pop()?.trim()
  return name || `cwa-data-${localDate(now)}.json`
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
  const response = await $cwa.cwaFetch.fetch.raw<unknown>(exportPath(userIri), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: proofBody(proof),
    retry: 0,
    timeout: TIMEOUT,
  })
  const data = response._data
  return {
    name: exportFileName(response.headers.get('content-disposition'), now),
    text: `${JSON.stringify(data, null, 2)}\n`,
    truncated: truncatedLists(data),
  }
}

export function saveFile({ name, text }: Pick<PersonalDataExportFile, 'name' | 'text'>) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url))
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
  const refusal = twoFactorRefusal(error)
  return refusal.kind === 'failed' || refusal.kind === 'forbidden' || refusal.kind === 'field' ? 'The site couldn\'t prepare the file. Try again.' : refusal.message
}
