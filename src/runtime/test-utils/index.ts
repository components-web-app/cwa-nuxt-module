// @cwa/nuxt/test-utils: what an editor package's Vitest specs use in place of the module's internals.
import { CwaServices } from '#cwa/cwa-services'

export { CwaManagerPanelArea } from './manager-panel-area'
export { createCwaFieldSaverDouble } from './field-saver-double'
export type { CwaFieldSaverCall, CwaFieldSaverDouble, CwaFieldSaverDoubleOptions } from './field-saver-double'
export { createCwaResourceModelDouble } from './resource-model-double'
export type { CwaResourceModel, CwaResourceModelDouble, CwaResourceModelDoubleOptions } from './resource-model-double'
export { createEditHolds as createCwaEditHolds } from '#cwa/resources/edit-holds'
export type { BusyReason as CwaBusyReason, EditHolds as CwaEditHolds } from '#cwa/resources/edit-holds'

export function createCwaServices(): CwaServices {
  return new CwaServices()
}
