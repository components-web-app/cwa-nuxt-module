// useCwaFieldSaver: an editor whose text the site's server saves shows that save's state and its conflicts, and is flushed before a publish or leaving the page.
import { computed, onScopeDispose, shallowRef, toValue, watch } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { writeFieldStates } from '#cwa/resources/field-state-writer'
import { registerFieldSaver } from '#cwa/resources/field-savers'
import type { FieldSaver, FieldSaverFailure } from '#cwa/resources/field-savers'
import { peerName } from '#cwa/resources/model-editors'
import type { RemoteFieldChange } from '#cwa/resources/model-editors'
import type { RemoteUser } from '#cwa/events/event-map'
import { getPublishedResourceState } from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { BusyReason } from '#cwa/resources/resources-manager'

export interface CwaFieldSaverOptions {
  flush: () => Promise<CwaResource | false>
  label?: string
}

export interface CwaFieldSaver {
  pending(): void
  saving(): void
  saved(resource?: CwaResource): void
  failed(message: string, retry?: () => unknown): void
  conflict(change: CwaFieldSaverConflict): void
  resolved(): void
  remoteChange: Readonly<Ref<RemoteFieldChange | undefined>>
  busy: Readonly<Ref<Exclude<BusyReason, 'beingDeleted'> | false>>
}

export interface CwaFieldSaverConflict {
  user?: RemoteUser
  value?: unknown
  keepMine: () => void | Promise<void>
  loadNew: () => void
}

type States = Parameters<Parameters<typeof writeFieldStates>[0]>[0]

const FLUSH_TIMEOUT = 10_000
const KEEP_MINE_FAILED = 'Your version could not be saved.'

export function useCwaFieldSaver(iri: MaybeRefOrGetter<string | undefined>, field: string, options: CwaFieldSaverOptions): CwaFieldSaver {
  const $cwa = useCwa()
  let at = toValue(iri)
  let isPending = false
  let flying = false
  let touched = false
  let stopped = false
  let unregisterPending: (() => void) | undefined
  const remoteChange = shallowRef<RemoteFieldChange>()
  const saver: FieldSaver = { iri: () => at, field, label: options.label }
  const unregisterSaver = registerFieldSaver($cwa, saver)

  function record(write: (states: States, target: string) => void) {
    const target = at
    if (!target || stopped) {
      return
    }
    touched = true
    writeFieldStates(states => write(states, target))
  }

  async function flush(target: string) {
    const settled = $cwa.resourcesManager.trackSave(target)
    let timer: ReturnType<typeof setTimeout> | undefined
    const answered = Promise.resolve().then(options.flush).then((resource) => {
      resource && $cwa.resourcesManager.storeResource({ resource })
      return resource
    }, () => false as const)
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), FLUSH_TIMEOUT)
    })
    const answer = await Promise.race([answered, timedOut])
    clearTimeout(timer)
    settled(!answer)
  }

  function register() {
    const target = at
    if (isPending && target && !unregisterPending && !stopped && !remoteChange.value) {
      unregisterPending = $cwa.resourcesManager.registerPendingUpdate(target, () => flush(target))
    }
  }

  function unregister() {
    unregisterPending?.()
    unregisterPending = undefined
  }

  function settle() {
    isPending = false
    unregister()
    const wasFlying = flying
    flying = false
    return wasFlying
  }

  function resolve(change: RemoteFieldChange) {
    if (remoteChange.value !== change) {
      return
    }
    remoteChange.value = undefined
    saver.conflict = undefined
    record((states, target) => states.held($cwa, target, field, undefined))
    register()
  }

  function raise({ user, value, keepMine, loadNew }: CwaFieldSaverConflict) {
    if (stopped) {
      return
    }
    let answered = false
    const answer = () => {
      const first = remoteChange.value === change && !answered
      answered = true
      return first
    }
    const change: RemoteFieldChange = {
      user,
      name: peerName(user?.name, !!user?.isSelf),
      value,
      accept: () => {
        if (answer()) {
          loadNew()
          resolve(change)
        }
      },
      keep: async () => {
        if (answer()) {
          await keepOrFail(keepMine, () => resolve(change))
        }
      },
    }
    remoteChange.value = change
    saver.conflict = change
    unregister()
    hold(change)
  }

  async function keepOrFail(keepMine: CwaFieldSaverConflict['keepMine'], answered = () => {}) {
    const refused = await Promise.resolve().then(keepMine).then(() => undefined, (error: unknown) => ({ error }))
    answered()
    refused && failed(refused.error instanceof Error && refused.error.name !== 'FetchError' && refused.error.message ? refused.error.message : KEEP_MINE_FAILED, () => keepOrFail(keepMine))
  }

  function failed(message: string, retry?: () => unknown) {
    if (stopped) {
      return
    }
    settle()
    const failure: FieldSaverFailure = {
      retry: retry && (() => {
        const target = at
        Promise.resolve(retry()).then((answer) => {
          if (!stopped || !answer || !target || saver.failure !== failure) {
            return
          }
          saver.failure = undefined
          typeof answer === 'object' && $cwa.resourcesManager.storeResource({ resource: answer as CwaResource })
          writeFieldStates(states => states.cleared($cwa, target, field))
        }, () => {})
      }),
      reset: () => {
        const target = at
        saver.failure = undefined
        target && writeFieldStates(states => states.cleared($cwa, target, field))
      },
    }
    saver.failure = failure
    record((states, target) => {
      states.unqueued($cwa, target, field)
      states.failed($cwa, target, [field], { message })
      states.trackFailedSave($cwa, { iri: target, field, label: () => options.label ?? field, ...failure })
    })
  }

  function hold(change: RemoteFieldChange) {
    const { user, name, value } = change
    record((states, target) => states.held($cwa, target, field, { ...(user && { user: { id: user.id, name } }), value }))
  }

  watch(() => toValue(iri), (next) => {
    const from = at
    at = next
    unregister()
    register()
    const wasFlying = flying
    touched && writeFieldStates(states => states.moved($cwa, from, next, field, wasFlying))
  }, { flush: 'sync' })

  onScopeDispose(() => {
    const target = at
    const wasFlying = settle()
    stopped = true
    remoteChange.value = undefined
    saver.conflict = undefined
    unregisterSaver()
    touched && !saver.failure && writeFieldStates(states => states.released($cwa, target, field, wasFlying))
  })

  return {
    remoteChange,
    busy: computed(() => {
      const target = toValue(iri)
      const reason = target ? $cwa.resourcesManager.isBusy(target) : false
      return reason === 'beingDeleted' ? false : reason
    }),
    conflict: raise,
    resolved() {
      remoteChange.value && resolve(remoteChange.value)
    },
    pending() {
      if (stopped) {
        return
      }
      saver.failure = undefined
      isPending = true
      register()
      record((states, target) => states.edited($cwa, target, field))
    },
    saving() {
      if (stopped) {
        return
      }
      saver.failure = undefined
      if (!flying) {
        flying = true
        record((states, target) => states.started($cwa, target, [field]))
        remoteChange.value && hold(remoteChange.value)
      }
    },
    saved(resource) {
      if (stopped) {
        return
      }
      settle()
      saver.failure = undefined
      const stackManager = $cwa.admin.resourceStackManager
      const moved = !!resource && !stopped && !!at && resource['@id'] !== at && stackManager.currentIri.value === at
      resource && !stopped && $cwa.resourcesManager.storeResource({ resource })
      moved && (stackManager.forcePublishedVersion.value = getPublishedResourceState({ data: resource }) === true ? undefined : false)
      record((states, target) => {
        states.unqueued($cwa, target, field)
        states.succeeded($cwa, target, [field], resource?.['@id'])
      })
    },
    failed,
  }
}
