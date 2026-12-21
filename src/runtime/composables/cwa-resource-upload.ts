// useCwaResourceUpload: uploads to a file field, downscaling images and holding files for a component not added yet.
import { computed, getCurrentScope, onScopeDispose, ref, watch } from 'vue'
import type { ComputedRef } from 'vue'
import { useCwaResourceEndpoint } from '#cwa/composables/cwa-resource-endpoint'
import { useCwa } from '#cwa/composables/cwa'
import { useNuxtApp } from '#imports'
import { writeFieldStates } from '#cwa/resources/field-state-writer'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import { fieldStateReporter, formatFileSize, heldUpload, holdUpload, releaseUpload, sendHeldUpload, sendUpload } from '#cwa/admin/saving/held-uploads'
import { createBrowserImageDownscaleDeps, downscaleImageFile, resolveImageDownscaleOptions } from '#cwa/composables/internal/image-downscale'
import type { ImageDownscaleOptions } from '#cwa/composables/internal/image-downscale'

export interface CwaResourceUploadOptions {
  field?: string
  label?: string
  imageDownscale?: Partial<ImageDownscaleOptions>
}

let unsaved = 0

export const useCwaResourceUpload = (iri: ComputedRef<string | undefined>, { field = 'file', label = 'File', imageDownscale }: CwaResourceUploadOptions = {}) => {
  const $cwa = useCwa()
  const vueApp = useNuxtApp().vueApp
  const resource = computed(() => iri.value ? $cwa.resources.getResource(iri.value).value : undefined)

  const fileData = computed(() => resource.value?.data?._metadata.mediaObjects?.[field]?.[0])

  const unsavedIri = `unsaved:${++unsaved}`
  const heldIri = computed(() => iri.value ?? unsavedIri)
  let waiting: File | undefined
  let preparing: Promise<File> | undefined
  let closed = false
  getCurrentScope() && onScopeDispose(() => {
    closed = true
    releaseUpload($cwa, unsavedIri, field)
  })

  function dropWaiting() {
    waiting = undefined
    releaseUpload($cwa, unsavedIri, field)
  }
  watch(iri, (now, before) => {
    before && !now && dropWaiting()
  }, { flush: 'sync' })

  const updating = ref(false)
  const readOnly = computed(() => !!iri.value && $cwa.resources.viewedIri === iri.value)

  const IDLE: CwaFieldState = { status: 'idle', waiting: false, slow: false }
  const state = computed<CwaFieldState>(() => resource.value?.fieldStates?.[field] ?? IDLE)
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

  const held = computed(() => heldUpload($cwa, heldIri.value, field))
  const persisted = computed(() => !!iri.value && resource.value?.data?._metadata?.persisted !== false)

  function retry() {
    if (lastSend) {
      return lastSend()
    }
    const sendIri = iri.value
    if (held.value && sendIri) {
      return send(() => sendHeldUpload($cwa, sendIri, field, updateEndpoint.value))
    }
    const at = iri.value
    at && writeFieldStates(states => states.retryWrite($cwa, at, field))
    return Promise.resolve()
  }

  async function reset() {
    lastSend = undefined
    dropWaiting()
    const at = iri.value
    at && writeFieldStates(states => states.cleared($cwa, at, field))
  }

  const file = computed(() => {
    if (fileData.value) {
      const url = fileData.value.contentUrl as string | undefined
      const path = url?.split('?')[0]
      const fromApi = !!path?.endsWith(`/download/${field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)}`)
      const query = [updateEndpoint.value.split('?')[1], 'download=true'].filter(Boolean).join('&')
      return {
        name: decodeURIComponent((!fromApi && path?.split('/').pop()) || label),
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
    if (!newFile || readOnly.value) {
      return
    }
    updating.value = true
    const isNew = !iri.value
    const prepared = downscaleImageFile(
      newFile,
      resolveImageDownscaleOptions($cwa.uploadConfig?.image, imageDownscale),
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
        closed || holdUpload($cwa, unsavedIri, field, uploadFile)
      }
      updating.value = false
      return
    }
    const uploadIri = heldIri.value
    if (!persisted.value) {
      holdUpload($cwa, uploadIri, field, uploadFile)
      const at = iri.value
      at && writeFieldStates(states => states.cleared($cwa, at, field))
      updating.value = false
      return
    }
    const endpoint = updateEndpoint.value
    held.value && holdUpload($cwa, uploadIri, field, uploadFile)
    lastSend = () => send(() => heldUpload($cwa, uploadIri, field)
      ? sendHeldUpload($cwa, uploadIri, field, endpoint)
      : sendUpload($cwa, uploadIri, field, uploadFile, endpoint))
    await lastSend()
  }

  async function confirmDelete() {
    const [{ confirmResourceAction }, { cantUndo }] = await Promise.all([import('#cwa/admin/dialogs/resource-confirm'), import('#cwa/admin/dialogs/cant-undo')])
    return confirmResourceAction(vueApp, {
      title: `Delete this ${label.toLowerCase()}?`,
      lines: [cantUndo()],
      keep: 'Don\'t delete',
      go: 'Permanently delete',
    })
  }

  async function handleInputDeleteFile() {
    if (!fileExists.value || readOnly.value) {
      return
    }
    if (!fileData.value) {
      dropWaiting()
      releaseUpload($cwa, heldIri.value, field)
      return
    }
    if (!await confirmDelete()) {
      return
    }
    lastSend = () => send(() => $cwa.resourcesManager.updateResource({
      endpoint: deleteEndpoint.value,
      data: {
        [field]: null,
      },
      onRequest: fieldStateReporter($cwa, field),
    }))
    await lastSend()
  }

  async function sendTo(createdIri: string) {
    await preparing
    if (waiting) {
      lastSend = undefined
      holdUpload($cwa, createdIri, field, waiting)
      dropWaiting()
    }
    if (!heldUpload($cwa, createdIri, field)) {
      return true
    }
    let sent = false
    await send(async () => {
      $cwa.resources.getResource(createdIri).value || await $cwa.fetchResource({ path: createdIri, shallowFetch: true })
      sent = await sendHeldUpload($cwa, createdIri, field)
    })
    return sent
  }

  return {
    sendTo,
    state,
    readOnly,
    retry,
    reset,
    file,
    updating,
    fileExists,
    handleInputChangeFile,
    handleInputDeleteFile,
  }
}
