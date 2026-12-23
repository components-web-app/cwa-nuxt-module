// A stand-in for useCwaFieldSaver that records what an editor reports and is busy while its resource's edits are held.
import { computed, shallowRef, toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import type { CwaFieldSaver, CwaFieldSaverOptions } from '#cwa/composables/cwa-field-saver'
import { peerName } from '#cwa/resources/model-editors'
import type { RemoteFieldChange } from '#cwa/resources/model-editors'
import type { EditHolds } from '#cwa/resources/edit-holds'

type Reported = 'pending' | 'saving' | 'saved' | 'failed' | 'conflict' | 'resolved'

export type CwaFieldSaverCall = { [K in Reported]: [K, ...Parameters<CwaFieldSaver[K]>] }[Reported]

export interface CwaFieldSaverDoubleOptions {
  holds?: EditHolds
}

export interface CwaFieldSaverDouble extends CwaFieldSaver {
  readonly calls: CwaFieldSaverCall[]
  readonly options: CwaFieldSaverOptions
  target(): string | undefined
}

export function createCwaFieldSaverDouble(iri: MaybeRefOrGetter<string | undefined>, options: CwaFieldSaverOptions, { holds }: CwaFieldSaverDoubleOptions = {}): CwaFieldSaverDouble {
  const calls: CwaFieldSaverCall[] = []
  const remoteChange = shallowRef<RemoteFieldChange>()
  const target = () => toValue(iri)

  const saver: CwaFieldSaverDouble = {
    calls,
    options,
    target,
    remoteChange,
    busy: computed(() => {
      const at = target()
      const reason = at && holds ? holds.isBusy(at) : false
      return reason === 'beingDeleted' ? false : reason
    }),
    pending: () => void calls.push(['pending']),
    saving: () => void calls.push(['saving']),
    saved: resource => void calls.push(['saved', resource]),
    failed: (message, retry) => void calls.push(['failed', message, retry]),
    resolved() {
      calls.push(['resolved'])
      remoteChange.value = undefined
    },
    conflict(raised) {
      calls.push(['conflict', raised])
      const answered = () => {
        const first = remoteChange.value === change
        first && (remoteChange.value = undefined)
        return first
      }
      const change: RemoteFieldChange = {
        user: raised.user,
        name: peerName(raised.user?.name, !!raised.user?.isSelf),
        value: raised.value,
        accept: () => answered() && raised.loadNew(),
        keep: async () => {
          if (answered()) {
            await Promise.resolve().then(raised.keepMine).catch((error: unknown) => saver.failed(error instanceof Error ? error.message : String(error)))
          }
        },
      }
      remoteChange.value = change
    },
  }
  return saver
}
