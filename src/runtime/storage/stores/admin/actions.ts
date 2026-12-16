// Actions of the admin store: turning edit mode on and off.
import type { CwaAdminStateInterface } from './state'

export interface CwaAdminActionsInterface {
  toggleEdit(isEditing?: boolean): void
}
export default function (adminState: CwaAdminStateInterface): CwaAdminActionsInterface {
  return {
    toggleEdit(isEditing?: boolean) {
      adminState.state.isEditing = isEditing !== undefined ? isEditing : !adminState.state.isEditing
    },
  }
}
