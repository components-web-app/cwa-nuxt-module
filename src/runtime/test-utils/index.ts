// @cwa/nuxt/test-utils: for package authors' Vitest specs, in place of the module's internals; it may change in a minor release.
import { CwaServices } from '#cwa/cwa-services'
import { createEditHolds, liveVersionKey } from '#cwa/resources/edit-holds'
import type { EditHolds } from '#cwa/resources/edit-holds'
import type Cwa from '#cwa/cwa'

export { CwaManagerPanelArea } from './manager-panel-area'
export { createCwaFieldSaverDouble } from './field-saver-double'
export type { CwaFieldSaverCall, CwaFieldSaverDouble, CwaFieldSaverDoubleOptions } from './field-saver-double'
export { createCwaResourceModelDouble } from './resource-model-double'
export type { CwaResourceModel, CwaResourceModelDouble, CwaResourceModelDoubleOptions } from './resource-model-double'
export type { BusyReason as CwaBusyReason, EditHolds as CwaEditHolds } from '#cwa/resources/edit-holds'

export function createCwaServices(): CwaServices {
  return new CwaServices()
}

export function createCwaEditHolds($cwa?: { resources: Pick<Cwa['resources'], 'getResource'> }): EditHolds {
  return createEditHolds($cwa ? liveVersionKey(iri => $cwa.resources.getResource(iri).value?.data) : undefined)
}
