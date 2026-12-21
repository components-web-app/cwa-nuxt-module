// A per-Cwa registry of services created on first use, each inside one effect scope.
import { effectScope } from 'vue'
import type { EffectScope, Ref, ShallowRef, WatchHandle } from 'vue'
import type { ComponentHistory } from './admin/editing/component-history'
import type { CloneMode } from './admin/clone/clone-mode'
import type { RealtimeLoader } from './resources/realtime-view'
import type { ModelEditor } from './resources/model-editors'
import type { FieldSaver } from './resources/field-savers'
import type { InstanceRegistry } from './admin/editing/manageable-instances'
import type { AdminBar } from './admin/editing/one-bar'
import type { ManagerPanel } from './admin/editing/manager-panel'
import type { PresenceServices } from './admin/realtime/presence'
import type { SessionLock } from './admin/account/session-lock'
import type { HeldUploads } from './admin/saving/held-uploads'
import type { RealtimeState } from './admin/realtime/remote-changes'
import type { WriteViolations } from './admin/saving/write-violations'
import type { InlineEditors } from './admin/editing/inline-editors'
import type { FailedSaves, FieldStateBookkeeping } from './admin/saving/field-states'
import type { LoadedPasswordPolicy } from './api/auth/password-policy'

export interface CwaServiceTypes {
  cloneMode: CloneMode
  componentHistory: ComponentHistory
  realtimeView: RealtimeLoader
  modelEditors: Set<ModelEditor>
  fieldSavers: Set<FieldSaver>
  wentLiveDrafts: Map<string, string>
  manageableInstances: InstanceRegistry
  oneBar: Ref<AdminBar>
  managerPanel: ShallowRef<ManagerPanel | undefined>
  presence: PresenceServices
  pageDataPresence: { answer?: Promise<boolean> }
  trashPresence: { answer?: Promise<boolean> }
  sessionLock: SessionLock
  heldUploads: HeldUploads
  remoteChanges: RealtimeState
  writeViolations: WriteViolations
  sitePath: { path: string }
  inlineEditors: InlineEditors
  failedSaves: FailedSaves
  fieldStates: FieldStateBookkeeping
  passwordPolicy: LoadedPasswordPolicy
  editModeStart: { started: boolean }
  inlineEditorWarm: { warmed: boolean }
  realtimeWatch: WatchHandle
}

export class CwaServices {
  private scope: EffectScope = effectScope(true)
  private readonly slots = new Map<keyof CwaServiceTypes, unknown>()

  public get<K extends keyof CwaServiceTypes>(key: K, create: () => NoInfer<CwaServiceTypes[K]>): CwaServiceTypes[K] {
    if (!this.slots.has(key)) {
      this.slots.set(key, this.scope.run(create))
    }
    return this.slots.get(key) as CwaServiceTypes[K]
  }

  public dispose() {
    this.scope.stop()
    this.slots.clear()
    this.scope = effectScope(true)
  }
}
