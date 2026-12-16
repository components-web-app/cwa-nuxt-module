// Holds files chosen for a component not added yet, and sends them once it exists.
import { shallowReactive, watch } from 'vue'
import type Cwa from '#cwa/cwa'
import type { MediaFile } from '#cwa/composables/public/cwa-file-types'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { writeFieldStates } from '#cwa/resources/field-state-writer'

export interface HeldUpload {
  file: File
  url?: string
  adding?: unknown
}

export interface HeldUploads {
  held: Map<string, HeldUpload>
  adds: number
}

function uploadsOf($cwa: Cwa): HeldUploads {
  return $cwa.services.get('heldUploads', () => {
    const held = shallowReactive(new Map<string, HeldUpload>())
    watch(() => staleKeys($cwa, held).length, stale => stale && releaseStale($cwa))
    return { held, adds: 0 }
  })
}

function heldOf($cwa: Cwa) {
  return uploadsOf($cwa).held
}

const keyOf = (iri: string, field: string) => `${iri}\u0000${field}`

function staleKeys($cwa: Cwa, held: Map<string, HeldUpload>) {
  return [...held].filter(([key, upload]) => upload.adding && upload.adding !== addingOf($cwa, key.split('\u0000')[0]!)).map(([key]) => key)
}

function releaseStale($cwa: Cwa) {
  if (uploadsOf($cwa).adds) {
    return
  }
  for (const key of staleKeys($cwa, heldOf($cwa))) {
    const [iri, field] = key.split('\u0000')
    releaseUpload($cwa, iri!, field!)
  }
}

export async function whileAdding<T>($cwa: Cwa, add: () => Promise<T>) {
  const uploads = uploadsOf($cwa)
  uploads.adds++
  try {
    return await add()
  }
  finally {
    uploads.adds--
    releaseStale($cwa)
  }
}

function addingOf($cwa: Cwa, iri: string) {
  return $cwa.resources.getResource(iri).value?.data?._metadata?.adding
}

export function releaseUpload($cwa: Cwa, iri: string, field: string) {
  const held = heldOf($cwa)
  const url = held.get(keyOf(iri, field))?.url
  url && URL.revokeObjectURL?.(url)
  held.delete(keyOf(iri, field))
}

export function holdUpload($cwa: Cwa, iri: string, field: string, file: File) {
  releaseUpload($cwa, iri, field)
  heldOf($cwa).set(keyOf(iri, field), { file, url: URL.createObjectURL?.(file), adding: addingOf($cwa, iri) })
}

export function heldUpload($cwa: Cwa, iri: string, field: string): HeldUpload | undefined {
  const held = heldOf($cwa).get(keyOf(iri, field))
  return held && held.adding === addingOf($cwa, iri) ? held : undefined
}

export function heldMedia($cwa: Cwa, iri: string, field: string): MediaFile | undefined {
  const held = heldUpload($cwa, iri, field)
  return held?.url ? { contentUrl: held.url, fileSize: held.file.size, mimeType: held.file.type, formattedFileSize: formatFileSize(held.file.size) } : undefined
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function heldFields($cwa: Cwa, iri: string) {
  const prefix = keyOf(iri, '')
  return [...heldOf($cwa).keys()]
    .filter(key => key.startsWith(prefix))
    .map(key => key.slice(prefix.length))
    .filter(field => !!heldUpload($cwa, iri, field))
}

export function moveHeldUploads($cwa: Cwa, from: string, to: string, fields: string[]) {
  const held = heldOf($cwa)
  for (const field of fields) {
    const upload = held.get(keyOf(from, field))!
    held.delete(keyOf(from, field))
    held.set(keyOf(to, field), { ...upload, adding: undefined })
  }
}

export function fieldStateReporter($cwa: Cwa, field: string) {
  return (sentTo: string, done?: Promise<{ resource?: CwaResource, error?: any }>) => {
    if (!done) {
      return
    }
    writeFieldStates(states => states.started($cwa, sentTo, [field]))
    done.then(({ resource: answer, error }) => writeFieldStates(states => states.settled($cwa, sentTo, [field], answer, error)))
  }
}

export async function sendUpload($cwa: Cwa, iri: string, field: string, file: File, endpoint = `${iri}/upload`) {
  const formData = new FormData()
  formData.append(field, file)
  const resource = await $cwa.resourcesManager.updateResource({
    iri,
    endpoint,
    data: formData,
    headers: {
      accept: '*/*',
    },
    onRequest: fieldStateReporter($cwa, field),
  })
  return !!resource
}

export async function sendHeldUpload($cwa: Cwa, iri: string, field: string, endpoint?: string) {
  const held = heldUpload($cwa, iri, field)
  if (!held) {
    return true
  }
  const sent = await sendUpload($cwa, iri, field, held.file, endpoint)
  sent && releaseUpload($cwa, iri, field)
  return sent
}
