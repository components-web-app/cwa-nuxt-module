// Loads the confirm dialog library and installs it once per app with its own id prefix.
import type { App, Component } from 'vue'
import { lazyImport } from '../../utils/lazy-import'

const library = lazyImport(() => import('vuejs-confirm-dialog'))
const installedApps = new WeakSet<App>()

function withIdPrefix(app: App, idPrefix: string): App {
  const config = Object.create(app.config, { idPrefix: { value: idPrefix } })
  const context = Object.create(app._context, { config: { value: config } })
  return Object.create(app, { _context: { value: context } })
}

export async function createConfirmDialog(app: App, component: Component) {
  const { install, createConfirmDialog: createLibraryDialog } = await library.load()
  if (!installedApps.has(app)) {
    install(withIdPrefix(app, 'cwa-confirm'))
    installedApps.add(app)
  }
  return createLibraryDialog(component as Parameters<typeof createLibraryDialog>[0])
}
