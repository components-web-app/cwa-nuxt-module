// A stand-in for useCwaResourceModel's field model, with the real shape, whose stored value, state and conflict a spec sets, and no presence: focusedBy is always empty and focus, blur and the listeners do nothing.
import { computed, shallowRef, toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import type { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import type { RemoteFieldChange } from '#cwa/resources/model-editors'
import type { EditHolds } from '#cwa/resources/edit-holds'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

export type CwaResourceModel<T> = ReturnType<typeof useCwaResourceModel<T>>

export interface CwaResourceModelDoubleOptions<T> {
  value?: T | null
  holds?: EditHolds
}

export type CwaResourceModelDouble<T> = CwaResourceModel<T> & {
  readonly writes: (T | null | undefined)[]
  store(value: T | null | undefined): void
  setRemoteChange(change: RemoteFieldChange<T> | undefined): void
  setState(state: CwaFieldState): void
  setReadOnly(readOnly: boolean): void
}

export function createCwaResourceModelDouble<T>(iri: MaybeRefOrGetter<string | undefined>, field: string, { value, holds }: CwaResourceModelDoubleOptions<T> = {}): CwaResourceModelDouble<T> {
  const stored = shallowRef<T | null | undefined>(value)
  const writes: (T | null | undefined)[] = []
  const remoteChange = shallowRef<RemoteFieldChange<T>>()
  const state = shallowRef<CwaFieldState>({ status: 'idle', waiting: false, slow: false })
  const readOnly = shallowRef(false)
  const noop = () => {}

  return {
    writes,
    state: computed(() => state.value),
    readOnly: computed(() => readOnly.value),
    busy: computed(() => {
      const at = toValue(iri)
      return at && holds ? holds.isBusy(at) : false
    }),
    retry: () => Promise.resolve(),
    reset: () => Promise.resolve(),
    invalid: noop,
    model: computed({
      get: () => stored.value,
      set: (written) => {
        writes.push(written)
        stored.value = written
      },
    }),
    remoteChange: computed(() => remoteChange.value),
    focus: noop,
    blur: noop,
    focusedBy: computed(() => []),
    focusListeners: { onFocusin: noop, onFocusout: noop, onPointerdown: noop },
    editorKey: { iri: () => toValue(iri), field },
    store: (next) => {
      stored.value = next
    },
    setRemoteChange: (change) => {
      remoteChange.value = change
    },
    setState: (next) => {
      state.value = next
    },
    setReadOnly: (next) => {
      readOnly.value = next
    },
  }
}
