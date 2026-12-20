// Names a file the API sends after the step-up, and words the refusals every such download shares.
import { twoFactorRefusal } from './two-factor'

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

export function downloadName(disposition: string | null | undefined, fallback: (day: string) => string, now: Date) {
  return dispositionName(disposition)?.split(/[/\\]/).pop()?.trim() || fallback(localDate(now))
}

export function downloadRefusal(error: unknown) {
  const refusal = twoFactorRefusal(error)
  return refusal.kind === 'failed' || refusal.kind === 'forbidden' || refusal.kind === 'field' ? 'The site couldn\'t prepare the file. Try again.' : refusal.message
}
