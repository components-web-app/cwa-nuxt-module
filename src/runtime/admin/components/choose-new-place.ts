// Starts move mode on a site page for a component in Trash whose old place can't take it back.
import type { Router } from 'vue-router'
import type Cwa from '#cwa/cwa'
import type { BinEntry } from '#cwa/api/reports/component-bin'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import { focusWhenReady } from '#cwa/admin/editing/action-focus'
import { sitePath } from '#cwa/admin/header/top-bar'

export async function chooseNewPlace($cwa: Cwa, router: Router, entry: BinEntry & { component: string }, name: string) {
  const { component, position, renderedOn } = entry
  await $cwa.fetchResource({ path: component, shallowFetch: true })
  if (!$cwa.resources.getResource(component).value?.data) {
    return false
  }
  $cwa.admin.toggleEdit(true)
  useCloneMode($cwa).start(component, name, { positionIri: position, fromLayout: false, from: { componentPosition: position } })
  await router.push(renderedOn.find(page => page.routePath)?.routePath ?? sitePath($cwa))
  focusWhenReady(() => document.querySelector<HTMLElement>('[data-testid="clone-mode-cancel"]'))
  return true
}
