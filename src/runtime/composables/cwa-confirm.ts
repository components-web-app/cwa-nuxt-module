import { useNuxtApp } from '#app/nuxt'
import type { CwaConfirmOptions } from '#cwa/types/confirm'

export type { CwaConfirmLine, CwaConfirmOptions, CwaConfirmTyped } from '#cwa/types/confirm'

export function typedMatches(typed: string, value: string) {
  return typed.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase()
}

export function typedCanStillMatch(typed: string, value: string) {
  return value.trim().toLocaleLowerCase().startsWith(typed.trimStart().toLocaleLowerCase())
}

export const useCwaConfirm = () => {
  const { vueApp } = useNuxtApp()
  return async (options: CwaConfirmOptions) => {
    const [{ createConfirmDialog }, { default: Confirm }] = await Promise.all([
      import('../admin/confirm-dialog'),
      import('../templates/components/core/ui/Confirm.vue'),
    ])
    const dialog = await createConfirmDialog(vueApp, Confirm)
    const { isCanceled } = await dialog.reveal({ ...options })
    return !isCanceled
  }
}
