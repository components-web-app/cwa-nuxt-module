// The panel covering the manager bar's tabs, one per Cwa: the newest replaces the one shown.
import { shallowRef } from 'vue'
import type { Component, ShallowRef } from 'vue'
import type Cwa from '#cwa/cwa'
import type { ResourceStackItem } from '#cwa/admin/resource-stack-manager'

export interface ManagerPanel {
  key: symbol
  title: () => string
  component: Component
  props: () => Record<string, unknown> | undefined
  selection?: ResourceStackItem
  close: () => void
}

type Host = Pick<Cwa, 'services' | 'admin' | 'resources'>

export function managerPanelOf($cwa: Pick<Host, 'services'>): ShallowRef<ManagerPanel | undefined> {
  return $cwa.services.get('managerPanel', () => shallowRef<ManagerPanel>())
}

export function openManagerPanel($cwa: Host, panel: ManagerPanel) {
  const selection = $cwa.admin.resourceStackManager.currentStackItem.value
  if (!selection) {
    panel.close()
    return
  }
  const shown = managerPanelOf($cwa)
  const replaced = shown.value
  panel.selection = selection
  shown.value = panel
  replaced !== panel && replaced?.close()
}

export function releaseManagerPanel($cwa: Pick<Host, 'services'>, panel: ManagerPanel) {
  const shown = managerPanelOf($cwa)
  if (shown.value === panel) {
    shown.value = undefined
  }
}

export function followSelection($cwa: Host, selection: ResourceStackItem | undefined) {
  const panel = managerPanelOf($cwa).value
  if (!panel) {
    return
  }
  const from = panel.selection
  const same = !!from && !!selection && (from.iri === selection.iri || from.domElements === selection.domElements || $cwa.resources.isIriPublishableEquivalent(from.iri, selection.iri))
  if (!same) {
    panel.close()
    return
  }
  panel.selection = selection
}
