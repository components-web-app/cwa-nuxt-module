// The manager bar's panel area alone, showing the panel a component opens with useCwaManagerPanel as the bar does.
import { defineComponent, h, onBeforeUnmount, shallowRef, watch } from 'vue'
import type { Component } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { followSelection, managerPanelOf } from '#cwa/admin/editing/manager-panel'
import ManagerPanel from '#cwa/templates/components/main/admin/resource-manager/_parts/ManagerPanel.vue'

export const CwaManagerPanelArea: Component = defineComponent({
  name: 'CwaManagerPanelArea',
  setup() {
    const $cwa = useCwa()
    const panel = managerPanelOf($cwa)
    const root = shallowRef<HTMLElement>()
    const entry = () => root.value?.querySelector<HTMLElement>('[data-testid="manager-panel-back"]')
    watch($cwa.admin.resourceStackManager.currentStackItem, selected => followSelection($cwa, selected))
    onBeforeUnmount(() => panel.value?.close())
    return () => h('div', { 'ref': root, 'data-testid': 'manager-bar' }, panel.value ? [h(ManagerPanel, { key: panel.value.key, panel: panel.value, entry })] : [])
  },
})
