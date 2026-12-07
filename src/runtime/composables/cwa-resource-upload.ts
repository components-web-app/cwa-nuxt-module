import { computed, getCurrentScope, onScopeDispose, ref, watch } from 'vue'
import type { ComputedRef } from 'vue'
import { useCwaResourceEndpoint } from '#cwa/composables/cwa-resource-endpoint'
import { useCwa } from '#cwa/composables/cwa'
import { useNuxtApp } from '#imports'
import { writeFieldStates } from '#cwa/resources/field-state-writer'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import { fieldStateReporter, heldUpload, holdUpload, releaseUpload, sendHeldUpload, sendUpload } from '#cwa/admin/held-uploads'
import { createBrowserImageDownscaleDeps, downscaleImageFile, resolveImageDownscaleOptions } from '#cwa/files/image-downscale'
import type { ImageDownscaleOptions } from '#cwa/files/image-downscale'

export interface CwaResourceUploadOps {
  imageDownscale?: Partial<ImageDownscaleOptions>
}

let unsaved = 0

export const useCwaResourceUpload = (iri: ComputedRef<string | undefined>, filename: string = 'file', fileDisplayType: string = 'File', ops?: CwaResourceUploadOps) => {
  const $cwa = useCwa()
  const vueApp = useNuxtApp().vueApp
  const resource = computed(() => iri.value ? $cwa.resources.getResource(iri.value).value : undefined)

  const fileData = computed(() => resource.value?.data?._metadata.mediaObjects?.[filename]?.[0])

  const unsavedIri = `unsaved:${++unsaved}`
  const heldIri = computed(() => iri.value ?? unsavedIri)
  let waiting: File | undefined
  let preparing: Promise<File> | undefined
  let closed = false
  getCurrentScope() && onScopeDispose(() => {
    closed = true
    releaseUpload($cwa, unsavedIri, filename)
  })

  function dropWaiting() {
    waiting = undefined
    releaseUpload($cwa, unsavedIri, filename)
  }
  watch(iri, (now, before) => {
    before && !now && dropWaiting()
  }, { flush: 'sync' })

  const updating = ref(false)

  const IDLE: CwaFieldState = { status: 'idle', waiting: false, slow: false }
  const state = computed<CwaFieldState>(() => resource.value?.fieldStates?.[filename] ?? IDLE)
  let lastSend: (() => Promise<void>) | undefined

  async function send(run: () => Promise<unknown>) {
    updating.value = true
    try {
      await run()
    }
    finally {
      updating.value = false
    }
  }

  const held = computed(() => heldUpload($cwa, heldIri.value, filename))
  const persisted = computed(() => !!iri.value && resource.value?.data?._metadata?.persisted !== false)

  function retry() {
    if (lastSend) {
      return lastSend()
    }
    const sendIri = iri.value
    if (held.value && sendIri) {
      return send(() => sendHeldUpload($cwa, sendIri, filename, updateEndpoint.value))
    }
    const entry = resource.value
    entry && writeFieldStates(states => states.retryWrite(entry, filename))
    return Promise.resolve()
  }

  async function reset() {
    lastSend = undefined
    dropWaiting()
    const entry = resource.value
    entry && writeFieldStates(states => states.cleared(entry, filename))
  }

  const file = computed(() => {
    if (fileData.value) {
      const url = fileData.value.contentUrl as string | undefined
      const path = url?.split('?')[0]
      const fromApi = !!path?.endsWith(`/download/${filename.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)}`)
      const query = [updateEndpoint.value.split('?')[1], 'download=true'].filter(Boolean).join('&')
      return {
        name: decodeURIComponent((!fromApi && path?.split('/').pop()) || fileDisplayType),
        size: fileData.value.formattedFileSize as string,
        url,
        downloadUrl: fromApi ? `${path}?${query}` : url,
        mimeType: fileData.value.mimeType as string | undefined,
      }
    }
    const holding = held.value
    return holding ? { name: holding.file.name, size: formatFileSize(holding.file.size), url: holding.url, mimeType: holding.file.type || undefined } : undefined
  })

  const fileExists = computed(() => !!fileData.value || !!held.value)

  const { endpoint: updateEndpoint } = useCwaResourceEndpoint(iri, '/upload')
  const { endpoint: deleteEndpoint } = useCwaResourceEndpoint(iri)

  async function handleInputChangeFile(newFile: File | undefined) {
    if (!newFile) {
      return
    }
    updating.value = true
    const isNew = !iri.value
    const prepared = downscaleImageFile(
      newFile,
      resolveImageDownscaleOptions($cwa.uploadConfig?.image, ops?.imageDownscale),
      createBrowserImageDownscaleDeps(),
    )
    if (isNew) {
      waiting = newFile
      preparing = prepared
    }
    const uploadFile = await prepared
    if (isNew) {
      if (waiting === newFile) {
        waiting = uploadFile
        closed || holdUpload($cwa, unsavedIri, filename, uploadFile)
      }
      updating.value = false
      return
    }
    const uploadIri = heldIri.value
    if (!persisted.value) {
      holdUpload($cwa, uploadIri, filename, uploadFile)
      const entry = resource.value
      entry && writeFieldStates(states => states.cleared(entry, filename))
      updating.value = false
      return
    }
    const endpoint = updateEndpoint.value
    held.value && holdUpload($cwa, uploadIri, filename, uploadFile)
    lastSend = () => send(() => heldUpload($cwa, uploadIri, filename)
      ? sendHeldUpload($cwa, uploadIri, filename, endpoint)
      : sendUpload($cwa, uploadIri, filename, uploadFile, endpoint))
    await lastSend()
  }

  async function confirmDelete() {
    const { confirmResourceAction } = await import('#cwa/admin/resource-confirm')
    return confirmResourceAction(vueApp, {
      title: `Delete this ${fileDisplayType.toLowerCase()}?`,
      description: 'This can\'t be undone.',
      keep: 'Don\'t delete',
      go: 'Delete',
    })
  }

  async function handleInputDeleteFile() {
    if (!fileExists.value) {
      return
    }
    if (!fileData.value) {
      dropWaiting()
      releaseUpload($cwa, heldIri.value, filename)
      return
    }
    if (!await confirmDelete()) {
      return
    }
    lastSend = () => send(() => $cwa.resourcesManager.updateResource({
      endpoint: deleteEndpoint.value,
      data: {
        [filename]: null,
      },
      onRequest: fieldStateReporter($cwa, filename),
    }))
    await lastSend()
  }

  async function sendTo(createdIri: string) {
    await preparing
    if (waiting) {
      lastSend = undefined
      holdUpload($cwa, createdIri, filename, waiting)
      dropWaiting()
    }
    if (!heldUpload($cwa, createdIri, filename)) {
      return true
    }
    let sent = false
    await send(async () => {
      $cwa.resources.getResource(createdIri).value || await $cwa.fetchResource({ path: createdIri, shallowFetch: true })
      sent = await sendHeldUpload($cwa, createdIri, filename)
    })
    return sent
  }

  return {
    sendTo,
    state,
    retry,
    reset,
    file,
    updating,
    fileExists,
    handleInputChangeFile,
    handleInputDeleteFile,
  }
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
