// Asks for the password and second factor, then saves the file the API answers with.
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useStepUpAction } from '#cwa/composables/internal/step-up-action'
import type { StepUpAction } from '#cwa/composables/internal/step-up-action'
import { saveFile } from '#cwa/utils/save-file'
import type { SavedFile } from '#cwa/utils/save-file'

export interface StepUpDownload<T extends SavedFile> extends Pick<StepUpAction<T>, 'step' | 'confirm' | 'send'> {
  failed: string
  refusal: (error: unknown) => string
}

export function useStepUpDownload() {
  const toast = useCwaToast()
  const stepUp = useStepUpAction()
  let busy = false

  return async function <T extends SavedFile>({ failed, refusal, ...action }: StepUpDownload<T>): Promise<T | undefined> {
    if (busy) {
      return
    }
    busy = true
    let outcome
    try {
      outcome = await stepUp(action)
    }
    finally {
      busy = false
    }
    if (outcome.kind === 'failed') {
      toast.show({ tone: 'error', title: failed, description: refusal(outcome.error) })
      return
    }
    if (outcome.kind !== 'done') {
      return
    }
    saveFile(outcome.value)
    return outcome.value
  }
}
