// Downloads your own or another user's personal data after the step-up and saves it as a JSON file.
import { computed } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useStepUpDownload } from '#cwa/composables/internal/step-up-download'
import { exportRefusal, requestPersonalDataExport, truncatedMessage } from '#cwa/api/auth/personal-data-export'

export interface PersonalDataOwner {
  iri: string
  name: string
}

export function usePersonalDataDownload(owner: () => { user?: PersonalDataOwner, hash?: string }) {
  const $cwa = useCwa()
  const toast = useCwaToast()
  const save = useStepUpDownload()

  const label = computed(() => owner().user ? 'Download their data' : 'Download my data')

  async function download() {
    const { user, hash } = owner()
    const file = await save({
      step: { button: label.value, ...(hash ? { hash } : {}) },
      confirm: {
        title: 'Confirm it\'s you',
        description: user ? `To download ${user.name}'s data, confirm it's you.` : 'To download your data, confirm it\'s you.',
        keep: 'Cancel',
        go: 'Download',
        tone: 'accent',
      },
      send: proof => requestPersonalDataExport($cwa, proof, user?.iri),
      failed: user ? 'Their data wasn\'t downloaded.' : 'Your data wasn\'t downloaded.',
      refusal: exportRefusal,
    })
    if (file?.truncated.length) {
      toast.show({ tone: 'warning', title: 'Some lists were cut short', description: truncatedMessage(file.truncated) })
    }
  }

  return { label, download }
}
