// Returns the element the Vue app is mounted in, if it has one.
import type { App } from 'vue'

export function appContainer(app: App): HTMLElement | undefined {
  const container: unknown = app._container
  return container instanceof HTMLElement ? container : undefined
}
