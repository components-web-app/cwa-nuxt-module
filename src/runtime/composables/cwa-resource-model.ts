// useCwaResourceModel: a resource field's two-way model, saved after a debounce, with save state, conflicts and presence.
import { computed, getCurrentInstance, onBeforeUnmount, ref, watch } from 'vue'
import type { Ref } from 'vue'
import debounce from 'lodash-es/debounce'
import get from 'lodash-es/get'
import isObject from 'lodash-es/isObject'
import set from 'lodash-es/set'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaResourceEndpoint } from '#cwa/composables/cwa-resource-endpoint'
import { editedIri, modelFieldLabel, registerModelEditor, typedLocalValue } from '#cwa/resources/model-editors'
import type { ModelEditor } from '#cwa/resources/model-editors'
import { writeFieldStates } from '#cwa/resources/field-state-writer'
import { latestChangeQueue } from '#cwa/composables/internal/latest-change-queue'
import { useFieldConflict } from '#cwa/composables/internal/field-conflict'
import { useFieldPresence } from '#cwa/composables/internal/field-presence'
import type { FailedSave } from '#cwa/admin/saving/field-states'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { CwaResource } from '#cwa/resources/resource-utils'

export type { FocusedPeer } from '#cwa/admin/realtime/presence'

interface Sent {
  endpoint: string
  data: Record<string, unknown>
  value: unknown
}

interface Change {
  value: any
  iri: string
  endpoint: string
  untrack?: () => void
}

export interface ResourceModelOps<T = any, S = any> {
  debounceTime?: number
  get?: (stored: S | null | undefined) => T | null | undefined
  set?: (shown: T | null | undefined) => S | null | undefined
  valid?: (value: S | null | undefined) => boolean
  alsoSend?: (value: S | null | undefined, iri: string) => Record<string, unknown> | undefined
  /** @internal */
  saved?: () => void
}

const IDLE: CwaFieldState = Object.freeze({ status: 'idle', waiting: false, slow: false })

export function useCwaResourceModel<T, S = T>(iri: Ref<string | undefined>, property: string | string[], ops?: ResourceModelOps<T, S>) {
  const proxy = getCurrentInstance()?.proxy
  const source = `input_${proxy?.$?.uid}`
  const $cwa = useCwa()
  const resource = computed(() => iri.value ? $cwa.resources.getResource(iri.value).value : undefined)

  const readOnly = computed(() => !!iri.value && $cwa.resources.viewedIri === iri.value)
  const busy = computed(() => iri.value ? $cwa.resourcesManager.isBusy(iri.value) : false)

  const { endpoint } = useCwaResourceEndpoint(iri)

  const storeValue = computed<T | undefined>(() => (resource.value?.data ? get(resource.value.data, property) : undefined))
  const rootProperty = computed(() => {
    if (Array.isArray(property)) {
      return property[0] || ''
    }
    return property.split('.')[0]?.split('[')[0] || ''
  })
  const rootStoreValue = computed(() => (resource.value?.data ? get(resource.value.data, rootProperty.value) : undefined))
  const editorKey = { iri: () => iri.value, field: rootProperty.value }
  const isNestedProperty = computed(() => Array.isArray(property) ? property.length > 1 : rootProperty.value !== property)

  const localValueWithIri = ref<{ [iri: string]: T | null | undefined }>({})
  const savedAs = ref<{ [iri: string]: { stored: unknown } | undefined }>({})
  const localValue = computed({
    get() {
      return iri.value ? localAt(iri.value) : undefined
    },
    set(newValue: T | null | undefined) {
      if (!iri.value || (isSaved(iri.value) && isEqual(localAt(iri.value), newValue))) {
        return
      }
      savedAs.value[iri.value] = undefined
      localValueWithIri.value[iri.value] = newValue
    },
  })

  function localAt(at: string) {
    const saved = savedAs.value[at]
    return saved && !isEqual(storedAt(at), saved.stored) ? undefined : localValueWithIri.value[at]
  }

  function isSaved(at: string | undefined) {
    return !!at && !!savedAs.value[at] && localAt(at) !== undefined
  }

  const pendingSubmit = ref(false)
  const handingOver = ref<{ to: string, value: T | null | undefined }>()

  const debounceTime = ops?.debounceTime !== undefined ? ops.debounceTime : 250
  let debounced: any
  let waitingIri: string | undefined
  let untrackPendingUpdate: (() => void) | undefined

  const requests = ref(0)
  const isSubmitting = computed(() => requests.value > 0)
  let debouncing = false
  const state = computed<CwaFieldState>(() => resource.value?.fieldStates?.[rootProperty.value] ?? IDLE)
  const { remoteChange, isHeld, conflict } = useFieldConflict<T>(iri, (at, held) => record(at, (states, target, field) => states.held($cwa, target, field, held)))
  const { focus, blur, focusedBy, focusListeners } = useFieldPresence($cwa, iri, () => rootProperty.value, source)
  const queue = latestChangeQueue<Change>({
    save: change => updateResource(change.value, change.iri, change.endpoint),
    isHeld,
    hold,
    queued: (change) => {
      pendingSubmit.value = true
      record(change.iri, (states, target, field) => states.edited($cwa, target, field))
    },
  })

  function rootValue(value: any, at = iri.value) {
    if (!isNestedProperty.value && !isObject(value)) {
      return value
    }
    const root = at === iri.value ? rootStoreValue.value : get(resourceAt(at)?.data, rootProperty.value)
    return set({ [rootProperty.value]: { ...root } }, property, value)[rootProperty.value]
  }

  function resourceAt(at: string | undefined) {
    return at === iri.value ? resource.value : at ? $cwa.resources.getResource(at).value : undefined
  }

  function storedAt(at: string | undefined) {
    const data = resourceAt(at)?.data
    return data ? get(data, property) : undefined
  }

  type States = Parameters<Parameters<typeof writeFieldStates>[0]>[0]

  function record(at: string | undefined, write: (states: States, target: string, field: string) => void) {
    const field = rootProperty.value
    at && writeFieldStates(states => write(states, at, field))
  }

  function onRequest(sentTo: string, done: Promise<{ resource?: CwaResource, error?: any }> | undefined, sent: Sent) {
    if (!done) {
      record(sentTo, (states, target, field) => states.skipped($cwa, target, field))
      return
    }
    const field = rootProperty.value
    writeFieldStates(states => states.started($cwa, sentTo, [field]))
    done.then(({ resource, error }) => writeFieldStates((states) => {
      states.settled($cwa, sentTo, [field], resource, error)
      error && states.trackFailedSave($cwa, failedSave(sentTo, sent))
    }))
  }

  function failedSave(sentTo: string, sent: Sent): FailedSave {
    const field = rootProperty.value
    return {
      iri: sentTo,
      field,
      label: () => modelFieldLabel(editorKey) ?? field,
      retry: () => {
        void $cwa.resourcesManager.updateResource({
          endpoint: sent.endpoint,
          data: sent.data,
          source,
          onRequest: (to, done) => {
            onRequest(to, done, sent)
            done?.then(({ error }) => {
              error || !isEqual(localValueWithIri.value[to], sent.value) || resetValue(to)
            })
          },
        })
      },
      reset: () => {
        for (const at of new Set([sentTo, ...$cwa.resources.findAllPublishableIris(sentTo)])) {
          resetValue(at)
          record(at, (states, target, field) => states.cleared($cwa, target, field))
        }
      },
    }
  }

  function cancelPending() {
    debounced?.cancel()
    debouncing = false
    untrackPendingUpdate?.()
    untrackPendingUpdate = undefined
    const dropped = [iri.value, ...queue.drop()]
    pendingSubmit.value = false
    new Set(dropped).forEach(at => record(at, (states, target, field) => states.unqueued($cwa, target, field)))
  }

  function hold(untrack?: () => void) {
    if (untrackPendingUpdate) {
      untrack?.()
      return
    }
    untrackPendingUpdate = untrack
  }

  function isEqual(value1: any, value2: any) {
    function requiresNormalizing(value: any) {
      const type = typeof value
      return value !== undefined && value !== null && (type === 'object' || Array.isArray(value))
    }

    function getNormalizedValue(value: any): string | null | undefined {
      return requiresNormalizing(value) ? JSON.stringify(value) : value
    }

    return getNormalizedValue(value1) === getNormalizedValue(value2)
  }

  function whereSaved(at: string) {
    return resourceAt(at)?.data ? at : editedIri($cwa, at)
  }

  function isUnchanged(stored: any, value: any) {
    return isEqual(stored ?? '', value ?? '')
  }

  async function updateResource(newLocalValue: any, typedIri: string | undefined, typedEndpoint: string): Promise<string | undefined> {
    if (!typedIri) {
      return
    }

    const mergeFromRoot = isNestedProperty.value || isObject(newLocalValue)

    mergeFromRoot && await $cwa.resourcesManager.getWaitForRequestPromise(typedEndpoint, rootProperty.value, source)

    const submittingIri = whereSaved(typedIri)
    const submittingEndpoint = typedEndpoint.replace(typedIri, submittingIri)

    if (ops?.valid && !ops.valid(newLocalValue)) {
      pendingSubmit.value = debouncing || queue.hasWaiting()
      record(submittingIri, (states, target, field) => states.unqueued($cwa, target, field))
      return
    }

    const submittingResource = resourceAt(submittingIri)
    const extra = submittingResource && ops?.alsoSend?.(rootValue(newLocalValue, submittingIri), submittingIri)
    const hasExtra = !!extra && Object.keys(extra).length > 0
    if (submittingResource === undefined || (!isSubmitting.value && !hasExtra && isUnchanged(storedAt(submittingIri), newLocalValue))) {
      pendingSubmit.value = debouncing || queue.hasWaiting()
      record(submittingIri, (states, target, field) => states.skipped($cwa, target, field))
      submittingIri === iri.value && !debouncing && isEqual(localValue.value, newLocalValue) && resetValue()
      return
    }

    requests.value++
    const submittingValue = rootValue(newLocalValue, submittingIri)

    pendingSubmit.value = debouncing || queue.hasWaiting()
    record(submittingIri, (states, target, field) => states.unqueued($cwa, target, field))
    let failed = false
    let local = false
    const data = {
      [rootProperty.value]: submittingValue,
      ...(hasExtra && extra),
    }
    const newResource = await $cwa.resourcesManager.updateResource({
      endpoint: submittingEndpoint,
      data,
      source,
      requestCompleteFn: answer => handOver(answer?.['@id']),
      onRequest: (sentTo, done) => {
        onRequest(sentTo, done, { endpoint: submittingEndpoint, data, value: newLocalValue })
        local = !done
        done?.then(({ error }) => {
          failed = !!error
        })
      },
    })
    requests.value--
    if (local || (newResource && !failed)) {
      ops?.saved?.()
    }

    const sentIri = whereSaved(submittingIri)
    const newIriReturned = newResource?.['@id'] && newResource['@id'] !== sentIri
    if (newIriReturned) {
      moveLocalValue(sentIri, newResource['@id'])
    }
    handingOver.value = undefined

    if (isEqual(storeValue.value, submittingValue) && isEqual(storeValue.value, localValue.value)) {
      resetValue()
    }
    else if (newResource && !failed && !local) {
      markSaved(newIriReturned ? newResource['@id'] : sentIri, newLocalValue)
    }
    return newResource?.['@id']
  }

  function markSaved(at: string, sent: unknown) {
    const local = localValueWithIri.value[at]
    if (local !== undefined && !isHeld() && isEqual(local, sent)) {
      savedAs.value[at] = { stored: storedAt(at) }
    }
  }

  function handOver(to: string | undefined) {
    handingOver.value = to && localValue.value !== undefined ? { to, value: localValue.value } : undefined
  }

  function handedOver(at: string | undefined) {
    return at && handingOver.value?.to === at ? handingOver.value.value : undefined
  }

  function moveLocalValue(from: string, to: string) {
    handingOver.value = undefined
    if (localValueWithIri.value[from] === undefined) {
      return
    }
    savedAs.value[to] = undefined
    localValueWithIri.value[to] = localValueWithIri.value[from]
    resetValue(from)
  }

  function carryLocalValue(from: string, to: string) {
    const local = localAt(from)
    if (local !== undefined && !isSaved(from)) {
      savedAs.value[to] = undefined
      localValueWithIri.value[to] = local
    }
  }

  function resetValue(resetIri?: string) {
    const useIri = resetIri || iri.value
    if (!useIri) {
      return
    }
    savedAs.value[useIri] = undefined
    localValueWithIri.value[useIri] = undefined
  }

  const unwatchLocalValue = watch(localValue, typed)
  const unwatchBusy = watch(busy, (now) => {
    now || typed(localValue.value)
  })

  function typed(newLocalValue: T | null | undefined) {
    if (newLocalValue === undefined || isSaved(iri.value) || busy.value) {
      return
    }
    if (debounced) {
      debounced.cancel()
    }
    waitingIri && waitingIri !== iri.value && resetValue(waitingIri)
    untrackPendingUpdate?.()
    pendingSubmit.value = true
    debouncing = true
    const typedIri = iri.value
    const typedEndpoint = endpoint.value
    waitingIri = typedIri
    record(typedIri, (states, target, field) => states.edited($cwa, target, field))
    const submit = debounce(() => {
      debouncing = false
      if (remoteChange.value) {
        return
      }
      const untrack = untrackPendingUpdate
      untrackPendingUpdate = undefined
      typedIri && typedIri !== iri.value && resetValue(typedIri)
      return typedIri ? queue.send({ value: newLocalValue, iri: typedIri, endpoint: typedEndpoint, untrack }) : untrack?.()
    }, debounceTime)
    debounced = submit
    untrackPendingUpdate = iri.value ? $cwa.resourcesManager.registerPendingUpdate(iri.value, (keepConflict = true) => remoteChange.value ? keepConflict && !remoteChange.value.fromPublish && remoteChange.value.keep() : submit.flush()) : undefined
    submit()
  }

  const model = computed<T | undefined | null>({
    get() {
      if (readOnly.value) {
        return storeValue.value ?? null
      }
      if (localValue.value !== undefined) {
        return localValue.value
      }
      const typedElsewhere = iri.value ? typedLocalValue($cwa, editor.property, iri.value) as T | null | undefined : undefined
      if (typedElsewhere !== undefined) {
        return typedElsewhere
      }
      if (storeValue.value === undefined) {
        return null
      }
      return storeValue.value
    },
    set(value) {
      if (!readOnly.value) {
        localValue.value = value
      }
    },
  })

  const editor: ModelEditor = {
    iri: () => iri.value,
    field: () => rootProperty.value,
    property: Array.isArray(property) ? property.join('.') : property,
    localAt: at => localAt(at) ?? handedOver(at),
    value: data => get(data, property),
    hasLocalChange: () => localValue.value !== undefined && !isSaved(iri.value),
    hasUnsentChange: () => pendingSubmit.value || (localValue.value !== undefined && !isSubmitting.value && !isSaved(iri.value)),
    localPatch: () => rootValue(localValue.value),
    discardLocal: () => {
      cancelPending()
      resetValue()
    },
    adopt: (value) => {
      localValue.value = value as T
    },
    handOver,
    moveTo: moveLocalValue,
    carryTo: carryLocalValue,
    holdAt: (at, value) => {
      savedAs.value[at] = undefined
      localValueWithIri.value[at] = value as T
    },
    submit: () => {
      const value = localValue.value
      cancelPending()
      return queue.start({ value, iri: iri.value!, endpoint: endpoint.value })
    },
    conflict,
  }
  const unregisterEditor = registerModelEditor($cwa, editor)

  function retry() {
    if (localValue.value === undefined || isSaved(iri.value)) {
      record(iri.value, (states, target, field) => states.retryWrite($cwa, target, field))
      return Promise.resolve()
    }
    const value = localValue.value
    cancelPending()
    return queue.send({ value, iri: iri.value!, endpoint: endpoint.value })
  }

  function invalid(message?: string) {
    record(iri.value, (states, target, field) => states.invalid($cwa, target, field, message))
  }

  async function reset() {
    if (remoteChange.value) {
      remoteChange.value.accept()
      return
    }
    cancelPending()
    resetValue()
    record(iri.value, (states, target, field) => states.cleared($cwa, target, field))
  }

  onBeforeUnmount(() => {
    blur()
    unregisterEditor()
    unwatchLocalValue()
    unwatchBusy()
  })

  const map = ops?.get || ops?.set
  const shown = map
    ? computed<T | null | undefined>({
        get: () => ops.get ? ops.get(model.value as S) : model.value as T,
        set: (value) => {
          model.value = (ops.set ? ops.set(value) : value) as any
        },
      })
    : model as unknown as typeof model
  const shownRemoteChange = map && ops.get
    ? computed(() => remoteChange.value ? { ...remoteChange.value, value: ops.get!(remoteChange.value.value as unknown as S) as T } : undefined)
    : remoteChange

  return {
    state,
    readOnly,
    busy,
    retry,
    reset,
    invalid,
    model: shown,
    remoteChange: shownRemoteChange,
    focus,
    blur,
    focusedBy,
    focusListeners,
    /** @internal */
    editorKey,
  }
}
