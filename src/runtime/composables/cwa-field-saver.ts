// useCwaFieldSaver: an editor whose text the site's server saves shows that save's state, and is flushed before a publish or leaving the page.
import { onScopeDispose, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { writeFieldStates } from '#cwa/resources/field-state-writer'
import { registerFieldSaver } from '#cwa/resources/field-savers'
import type { FieldSaver } from '#cwa/resources/field-savers'
import { getPublishedResourceState } from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'

export interface CwaFieldSaverOptions {
  flush: () => Promise<CwaResource | false>
  label?: string
}

export interface CwaFieldSaver {
  pending(): void
  saving(): void
  saved(resource?: CwaResource): void
  failed(message: string, retry?: () => void): void
}

type States = Parameters<Parameters<typeof writeFieldStates>[0]>[0]

const FLUSH_TIMEOUT = 10_000

export function useCwaFieldSaver(iri: MaybeRefOrGetter<string | undefined>, field: string, options: CwaFieldSaverOptions): CwaFieldSaver {
  const $cwa = useCwa()
  let at = toValue(iri)
  let isPending = false
  let flying = false
  let touched = false
  let stopped = false
  let unregisterPending: (() => void) | undefined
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
    if (isPending && target && !unregisterPending && !stopped) {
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
    unregisterSaver()
    touched && writeFieldStates(states => states.released($cwa, target, field, wasFlying))
  })

  return {
    pending() {
      saver.failure = undefined
      isPending = true
      register()
      record((states, target) => states.edited($cwa, target, field))
    },
    saving() {
      saver.failure = undefined
      if (!flying) {
        flying = true
        record((states, target) => states.started($cwa, target, [field]))
      }
    },
    saved(resource) {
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
    failed(message, retry) {
      settle()
      saver.failure = {
        retry,
        reset: () => {
          saver.failure = undefined
          record((states, target) => states.cleared($cwa, target, field))
        },
      }
      record((states, target) => {
        states.unqueued($cwa, target, field)
        states.failed($cwa, target, [field], { message })
      })
    },
  }
}
