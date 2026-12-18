// useCwaManagerPanel: covers the manager bar's tabs with a component's own controls; useCwaManagerPanelView: opens a view inside that panel.
import { inject, onScopeDispose, toValue, watch } from 'vue'
import type { Component, MaybeRefOrGetter, Ref } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { openManagerPanel, releaseManagerPanel } from '#cwa/admin/editing/manager-panel'
import type { ManagerPanel } from '#cwa/admin/editing/manager-panel'
import { managerPanelViewsKey } from '#cwa/templates/components/core/ui/field-keys'

export interface CwaManagerPanelOptions {
  title: MaybeRefOrGetter<string>
  component: Component
  props?: MaybeRefOrGetter<Record<string, unknown> | undefined>
}

export function useCwaManagerPanel(shown: Ref<boolean>, options: CwaManagerPanelOptions) {
  const $cwa = useCwa()
  const panel: ManagerPanel = {
    key: Symbol('cwa-manager-panel'),
    title: () => toValue(options.title),
    component: options.component,
    props: () => toValue(options.props),
    close() {
      releaseManagerPanel($cwa, panel)
      shown.value = false
    },
  }
  watch(shown, on => on ? openManagerPanel($cwa, panel) : releaseManagerPanel($cwa, panel), { immediate: true, flush: 'sync' })
  onScopeDispose(panel.close)
}

export function useCwaManagerPanelView(shown: Ref<boolean>, title: MaybeRefOrGetter<string>) {
  const views = inject(managerPanelViewsKey, undefined)
  if (!views) {
    return
  }
  const view = {
    title: () => toValue(title),
    back() {
      shown.value = false
    },
  }
  const hide = () => {
    const index = views.indexOf(view)
    index > -1 && views.splice(index, 1)
  }
  watch(shown, on => on ? views.push(view) : hide(), { immediate: true, flush: 'sync' })
  onScopeDispose(hide)
}
