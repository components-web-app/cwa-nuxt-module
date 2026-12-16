// Downloads your own or another user's personal data after the step-up and saves it as a JSON file.
import { computed } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { useStepUpAction } from '#cwa/composables/step-up-action'
import { exportRefusal, requestPersonalDataExport, truncatedMessage } from '#cwa/api/auth/personal-data-export'
import { saveFile } from '#cwa/utils/save-file'

export interface PersonalDataOwner {
  iri: string
  name: string
}

export function usePersonalDataDownload(owner: () => { user?: PersonalDataOwner, hash?: string }) {
  const $cwa = useCwa()
  const toast = useCwaToast()
  const stepUp = useStepUpAction()

  const label = computed(() => owner().user ? 'Download their data' : 'Download my data')
  let busy = false

  async function download() {
    if (busy) {
      return
    }
    const { user, hash } = owner()
    busy = true
    let outcome
    try {
      outcome = await stepUp({
        step: { button: label.value, ...(hash ? { hash } : {}) },
        confirm: {
          title: 'Confirm it\'s you',
          description: user ? `To download ${user.name}'s data, confirm it's you.` : 'To download your data, confirm it\'s you.',
          keep: 'Cancel',
          go: 'Download',
          tone: 'accent',
        },
        send: proof => requestPersonalDataExport($cwa, proof, user?.iri),
      })
    }
    finally {
      busy = false
    }
    if (outcome.kind === 'failed') {
      toast.show({ tone: 'error', title: user ? 'Their data wasn\'t downloaded.' : 'Your data wasn\'t downloaded.', description: exportRefusal(outcome.error) })
      return
    }
    if (outcome.kind !== 'done') {
      return
    }
    saveFile({ name: outcome.value.name, text: outcome.value.text, type: 'application/json;charset=utf-8' })
    if (outcome.value.truncated.length) {
      toast.show({ tone: 'warning', title: 'Some lists were cut short', description: truncatedMessage(outcome.value.truncated) })
    }
  }

  return { label, download }
}
