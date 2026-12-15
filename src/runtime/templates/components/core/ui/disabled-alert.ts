// Opens the alert that says why a disabled menu option can't be chosen.
import type { App } from 'vue'
import { disabledReasons, disabledTitle } from './menu-entries'
import type { MenuItem } from './menu-entries'

export async function explainDisabled(app: App, item: MenuItem) {
  const reasons = disabledReasons(item)
  const [{ createConfirmDialog }, { default: Confirm }] = await Promise.all([
    import('#cwa/admin/dialogs/confirm-dialog'),
    import('./Confirm.vue'),
  ])
  const dialog = await createConfirmDialog(app, Confirm)
  await dialog.reveal({
    title: disabledTitle(item),
    ...(reasons.length > 1 ? { list: reasons } : { description: reasons[0] }),
    keep: 'OK',
  })
}
