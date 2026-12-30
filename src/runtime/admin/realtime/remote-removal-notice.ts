// Tells the admin when someone else published or deleted what they had selected or were cloning.
import type { NuxtApp } from 'nuxt/app'
import type Cwa from '#cwa/cwa'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import { ErrorType } from '#cwa/storage/stores/error/state'
import type { RemoteRemoval } from '#cwa/events/event-map'

export function remoteRemovalNotice($cwa: Cwa, nuxtApp: NuxtApp) {
  return ({ iri, kind, published, liveIri, unsavedMoved }: RemoteRemoval) => {
    const stackManager = $cwa.admin.resourceStackManager
    const selected = stackManager.currentIri.value === iri || stackManager.resourceStack.value.some(item => item.iri === iri)
    const cloneMode = useCloneMode($cwa)
    const cloneSource = cloneMode.source.value
    const isCloneSource = !!cloneSource && (cloneSource.iri === iri || cloneSource.move?.positionIri === iri)
    return async () => {
      if (selected) {
        liveIri ? stackManager.followPublished(iri, liveIri) : $cwa.admin.emptyStack()
      }
      isCloneSource && cloneMode.end()

      let outcome: string | undefined
      let saved = true
      if (unsavedMoved) {
        saved = await unsavedMoved
        outcome = `Your unsaved changes ${saved ? 'were saved to a new draft' : 'could not be saved'}.`
      }
      if (published && (outcome || (selected && !isCloneSource))) {
        nuxtApp.runWithContext(() => useCwaToast().show({ tone: saved ? 'info' : 'error', title: 'Draft published by someone else', description: outcome }))
        return
      }
      if (liveIri && selected && !isCloneSource) {
        const description = ['You\'re now editing the live version.', outcome].filter(Boolean).join(' ')
        nuxtApp.runWithContext(() => useCwaToast().show({ tone: saved ? 'info' : 'error', title: 'Draft deleted by someone else', description }))
        return
      }
      let detail: string | undefined
      if (outcome) {
        detail = `The ${kind} you were editing was removed by someone else. ${outcome}`
      }
      else if (isCloneSource) {
        detail = `The component being ${cloneSource.move ? 'moved' : 'cloned'} was removed by someone else.`
      }
      else if (selected) {
        detail = `The ${kind} you had selected was removed by someone else.`
      }
      detail && $cwa.resourcesManager.addError({
        type: ErrorType.SERVER,
        statusCode: 404,
        detail,
        violations: [],
        timestamp: Date.now(),
      })
    }
  }
}
