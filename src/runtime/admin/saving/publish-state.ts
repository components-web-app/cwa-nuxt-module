// Publish and schedule state for a resource, shared by the bar's CTA and the Publish tab.
import { computed } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { getPublishedResourceState } from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { showBarIssue } from '#cwa/admin/editing/inline-editors'
import { tryUseNuxtApp } from '#app/nuxt'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { realtimeView } from '#cwa/resources/realtime-view'
import { publishOverLiveConfirm } from '#cwa/admin/realtime/other-version'

export type PublishAction = 'Publish now' | 'Schedule'

const SCHEDULING = 'publishScheduling'
const SCHEDULE_VALUE = 'publishScheduleValue'
const SAVING = 'publishSaving'
const FAILED = 'publishFailed'

export function usePublishState($cwa: Cwa, iri: Ref<string | undefined>, given?: Ref<CwaResource | undefined>) {
  const stack = $cwa.admin.resourceStackManager
  const nuxtApp = tryUseNuxtApp()
  let asking = false
  const resource = computed(() => given ? given.value : iri.value ? $cwa.resources.getResource(iri.value).value?.data : undefined)
  const published = computed(() => resource.value ? getPublishedResourceState({ data: resource.value }) : undefined)

  const scheduledAt = computed<string | undefined>(() => {
    const publishedAt = resource.value?.publishedAt
    if (published.value !== false || !publishedAt) {
      return
    }
    return new Date(publishedAt).getTime() > Date.now() ? publishedAt : undefined
  })

  const scheduling = computed<boolean>({
    get: () => stack.getState(SCHEDULING) ?? !!scheduledAt.value,
    set: value => stack.setState(SCHEDULING, value),
  })

  const scheduleValue = computed<string | null>({
    get: () => {
      const chosen = stack.getState(SCHEDULE_VALUE)
      return chosen === undefined ? scheduledAt.value ?? null : chosen
    },
    set: value => stack.setState(SCHEDULE_VALUE, value),
  })

  const saving = computed(() => !!stack.getState(SAVING))

  const failed = computed(() => stack.getState(FAILED) !== undefined)

  const action = computed<PublishAction | undefined>(() => {
    if (published.value !== false) {
      return
    }
    return scheduling.value ? 'Schedule' : 'Publish now'
  })

  function due(publishedAt: string | null) {
    return publishedAt && publishedAt !== 'now' && new Date(publishedAt).getTime() <= Date.now() ? 'now' : publishedAt
  }

  async function save(publishedAt: string | null) {
    const endpoint = iri.value
    if (!endpoint || saving.value || asking) {
      return
    }
    const persisted = resource.value?._metadata?.persisted !== false
    stack.setState(SAVING, true)
    stack.setState(FAILED, undefined)
    try {
      const saved = await $cwa.resourcesManager.updateResource({
        endpoint,
        data: { publishedAt },
        retry,
        onHeld: () => showBarIssue($cwa),
      })
      persisted && !saved && stack.setState(FAILED, publishedAt)
      return saved
    }
    finally {
      stack.setState(SAVING, false)
    }
  }

  async function goesOverLive(endpoint: string, publishing: PublishAction) {
    const view = await realtimeView($cwa).load()
    const options = publishOverLiveConfirm(view?.inOtherVersion(endpoint) ?? [], publishing)
    if (!options) {
      return true
    }
    const ask = nuxtApp ? await nuxtApp.runWithContext(() => useCwaConfirm()) : useCwaConfirm()
    return ask(options)
  }

  async function run() {
    const endpoint = iri.value
    const publishing = action.value
    const chosen = publishing === 'Publish now' ? 'now' : publishing === 'Schedule' ? scheduleValue.value : undefined
    if (!endpoint || !publishing || !chosen || saving.value || asking) {
      return
    }
    asking = true
    try {
      if (!await goesOverLive(endpoint, publishing)) {
        return
      }
    }
    finally {
      asking = false
    }
    return save(due(chosen))
  }

  function retry() {
    const attempted = stack.getState(FAILED)
    return attempted === undefined ? undefined : save(due(attempted))
  }

  function cancelSchedule() {
    if (saving.value || asking) {
      return
    }
    stack.setState(SCHEDULE_VALUE, undefined)
    return save(null)
  }

  return { published, scheduledAt, scheduling, scheduleValue, saving, failed, action, run, retry, cancelSchedule }
}
