import { effectScope } from 'vue'
import type { EffectScope, Ref, WatchHandle } from 'vue'
import type { CloneMode } from './admin/clone-mode'
import type { RealtimeLoader } from './resources/realtime-view'
import type { ModelEditor } from './resources/model-editors'
import type { InstanceRegistry } from './admin/manageable-instances'
import type { AdminBar } from './admin/one-bar'
import type { PresenceServices } from './admin/presence'
import type { SessionLock } from './admin/session-lock'
import type { HeldUploads } from './admin/held-uploads'
import type { RealtimeState } from './admin/remote-changes'
import type { WriteViolations } from './admin/write-violations'
import type { InlineEditors } from './admin/inline-editors'
import type { FailedSaves, FieldStateBookkeeping } from './admin/field-states'
import type { LoadedPasswordPolicy } from './api/password-policy'

export interface CwaServiceTypes {
  cloneMode: CloneMode
  realtimeView: RealtimeLoader
  modelEditors: Set<ModelEditor>
  manageableInstances: InstanceRegistry
  oneBar: Ref<AdminBar>
  presence: PresenceServices
  pageDataPresence: { answer?: Promise<boolean> }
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
