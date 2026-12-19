// Mounts the Toaster in its own Vue app and exposes show and dismiss.
import { createApp } from 'vue'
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

export function mountToaster(): CwaToaster {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const toaster = createApp(Toaster)
  toaster.config.idPrefix = 'cwa-toast'
  return toaster.mount(host) as unknown as CwaToaster
}
