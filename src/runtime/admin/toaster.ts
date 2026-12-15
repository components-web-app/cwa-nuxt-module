// Mounts the Toaster in its own Vue app and exposes show and dismiss.
import { createApp } from 'vue'
import type { App } from 'vue'
import { appContainer } from '#cwa/admin/editing/app-container'
import Toaster from '#cwa/templates/components/core/ui/Toaster.vue'

export type CwaToastTone = 'success' | 'info' | 'warning' | 'error'

export interface CwaToastAction {
  label: string
  primary?: boolean
  onClick: () => void
}

export interface CwaToastOptions {
  id?: string
  tone: CwaToastTone
  title: string
  description?: string
  actions?: CwaToastAction[]
  duration?: number
  onClose?: () => void
}

export interface CwaToaster {
  show: (options: CwaToastOptions) => void
  dismiss: (id: string) => void
}

export function mountToaster(app: App): CwaToaster {
  const host = document.createElement('div')
  ;(appContainer(app) ?? document.body).appendChild(host)
  const toaster = createApp(Toaster)
  toaster.config.idPrefix = 'cwa-toast'
  return toaster.mount(host) as unknown as CwaToaster
}
