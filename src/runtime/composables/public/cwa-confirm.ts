// useCwaConfirm: opens the kit's confirm dialog, loaded on demand, and resolves whether the user went ahead.
import { useNuxtApp } from '#app/nuxt'
import type { CwaConfirmOptions } from '#cwa/types/confirm'

export type { CwaConfirmLine, CwaConfirmOptions, CwaConfirmTyped } from '#cwa/types/confirm'

export const useCwaConfirm = () => {
  const { vueApp } = useNuxtApp()
  return async (options: CwaConfirmOptions) => {
    const [{ createConfirmDialog }, { default: Confirm }] = await Promise.all([
      import('../../admin/dialogs/confirm-dialog'),
      import('../../templates/components/core/ui/Confirm.vue'),
    ])
    const dialog = await createConfirmDialog(vueApp, Confirm)
    const { isCanceled } = await dialog.reveal({ ...options })
    return !isCanceled
  }
}
