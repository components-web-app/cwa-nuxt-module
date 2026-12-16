import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { gzipSync } from 'node:zlib'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startStubApi } from './stub-api.mjs'

const apiPort = Number(process.env.E2E_API_PORT || 18382)
const appPort = Number(process.env.E2E_APP_PORT || 3382)
const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../playground/.output')
const serverEntry = resolve(outputDir, 'server/index.mjs')
const chunkDir = resolve(outputDir, 'public/_nuxt')
const appBase = `http://127.0.0.1:${appPort}`

const gzipCeiling = 174500

const required = [
  { marker: 'cwa-start', source: 'core/ComponentPosition.vue' },
]

const forbidden = [
  { marker: 'm5.69507059 20.3811012', source: 'core/assets/IconComponents.vue' },
  { marker: 'Manageable resource listener called to select component', source: 'admin/manageable-resource.ts' },
  { marker: 'vuejs-confirm-dialog-root', source: 'vuejs-confirm-dialog' },
  { marker: 'were saved to a new draft', source: 'admin/realtime/remote-changes.ts' },
  { marker: 'Real-time presence is turned off on the API', source: 'admin/realtime/presence.ts' },
  { marker: 'Collaborative editing unavailable', source: 'header/_parts/PresenceIndicator.vue' },
  { marker: 'cwa:z-peer-outline', source: 'resource-manager/_parts/PeerOutlines.vue' },
  { marker: 'draft-marker-tooltip', source: 'resource-manager/_parts/DraftMarkers.vue' },
  { marker: 'field-presence-flag', source: 'ui/FieldPresence.vue' },
  { marker: 'remote-change-accept', source: 'ui/RemoteChangeConflict.vue' },
  { marker: 'Formats and prices', source: 'cwa-extension-page-data' },
  { marker: 'cwa-fullscreen-dialog', source: 'core/ui/Toaster.vue' },
  { marker: 'The request could not be sent.', source: 'admin/saving/field-states.ts' },
  { marker: 'remoteCursors', source: 'playground/app/tiptap/co-editing.ts' },
  { marker: 'Paragraphs, headings, lists and links', source: 'defineCwaConfig description in playground HtmlContent.vue (#453)' },
  { marker: 'Blue Background', source: 'defineCwaConfig style label in playground layouts/primary.vue (#453)' },
  { marker: 'data-cwa-admin-icon', source: 'cwa-admin-resources' },
  { marker: 'alt text</strong> for screen readers', source: 'Markdown description HTML in cwa-admin-resources, from playground Image.vue' },
  { marker: 'assistant_authorization_requests', source: 'api/auth/assistant-connections.ts' },
  { marker: 'Allow an assistant to use this site', source: 'layer/pages/_cwa/connect.vue' },
  { marker: 'Already in this group', source: 'resource-manager/_parts/AddComponentDialog.vue' },
  { marker: '`pages`,`data`,`routes`,`layouts`,`users`', source: 'cwa-admin-options, the playground\'s cwa.admin.topBar' },
  { marker: 'Introduction Content', source: 'cwa-page-data, the playground\'s NestedPageData.ts (#455)' },
]

let stub
let app
let appLog = ''
let cleanedUp = false

function cleanup() {
  if (cleanedUp) {
    return
  }
  cleanedUp = true
  if (app && app.exitCode === null && app.signalCode === null) {
    app.kill('SIGTERM')
    const hardKill = setTimeout(() => app.kill('SIGKILL'), 3000)
    hardKill.unref()
  }
  if (stub) {
    stub.closeAllConnections?.()
    stub.close()
  }
}

function waitForAppExit() {
  if (!app || app.exitCode !== null || app.signalCode !== null) {
    return Promise.resolve()
  }
  return new Promise(resolveExit => app.once('exit', resolveExit))
}

async function finish(code) {
  cleanup()
  await waitForAppExit()
  process.exit(code)
}

process.on('SIGINT', () => finish(130))
process.on('SIGTERM', () => finish(143))
process.on('exit', cleanup)
process.on('uncaughtException', (error) => {
  console.error(error)
  finish(1)
})
process.on('unhandledRejection', (error) => {
  console.error(error)
  finish(1)
})

function assertPortFree(port) {
  return new Promise((resolvePort, reject) => {
    const probe = net.createServer()
    probe.once('error', () => reject(new Error(`Port ${port} is already in use`)))
    probe.listen(port, '127.0.0.1', () => probe.close(resolvePort))
  })
}

async function waitForApp() {
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    if (app.exitCode !== null) {
      throw new Error(`Playground server exited with code ${app.exitCode}\n${appLog.slice(-4000)}`)
    }
    const status = await fetch(`${appBase}/static?ready=${Date.now()}`, { redirect: 'manual' })
      .then(async (response) => {
        await response.text()
        return response.status
      })
      .catch(() => 0)
    if (status === 200) {
      return
    }
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error(`Playground server did not become ready on ${appBase}\n${appLog.slice(-4000)}`)
}

function readPreloads(html) {
  const files = [...new Set([...html.matchAll(/<link[^>]+rel="modulepreload"[^>]*>|<script[^>]+type="module"[^>]*>/g)]
    .map(([tag]) => tag.match(/(?:href|src)="[^"]*\/_nuxt\/([^"]+)"/)?.[1])
    .filter(Boolean))]
  return files.map((file) => {
    const path = resolve(chunkDir, file)
    if (!existsSync(path)) {
      throw new Error(`The page preloads a missing chunk: ${file}`)
    }
    return { file, contents: readFileSync(path, 'utf8') }
  })
}

async function main() {
  if (!existsSync(serverEntry)) {
    throw new Error(`No playground build at ${serverEntry}. Run "pnpm run dev:build" first.`)
  }
  await assertPortFree(apiPort)
  await assertPortFree(appPort)

  stub = await startStubApi(apiPort)

  const apiUrl = `http://127.0.0.1:${apiPort}/_api`
  app = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      NITRO_HOST: '127.0.0.1',
      PORT: String(appPort),
      NITRO_PORT: String(appPort),
      NUXT_CWA_API_URL: apiUrl,
      NUXT_PUBLIC_CWA_API_URL_BROWSER: apiUrl,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const capture = (chunk) => {
    appLog = (appLog + chunk.toString()).slice(-20000)
  }
  app.stdout.on('data', capture)
  app.stderr.on('data', capture)

  await waitForApp()

  const response = await fetch(`${appBase}/real`, { redirect: 'manual' })
  const html = await response.text()
  if (response.status !== 200 || !html.includes('E2E Real Page')) {
    throw new Error(`The visitor page did not render (status ${response.status})\n${appLog.slice(-4000)}`)
  }

  const chunks = readPreloads(html)
  const raw = chunks.reduce((total, chunk) => total + chunk.contents.length, 0)
  const gzip = chunks.reduce((total, chunk) => total + gzipSync(chunk.contents, { level: 9 }).length, 0)
  console.log(`Visitor page /real modulepreloads: ${chunks.length} chunks, ${raw} B raw, ${gzip} B gzip (ceiling ${gzipCeiling} B)`)

  const failures = []
  for (const { marker, source } of required) {
    const present = chunks.some(chunk => chunk.contents.includes(marker))
    console.log(`  ${present ? 'present' : 'MISSING'} ${source} (${marker})`)
    if (!present) {
      failures.push(`${source} is not preloaded, so the absence checks below prove nothing`)
    }
  }
  for (const { marker, source } of forbidden) {
    const hits = chunks.filter(chunk => chunk.contents.includes(marker)).map(chunk => chunk.file)
    console.log(`  ${hits.length ? 'FOUND  ' : 'absent '} ${source} (${marker})${hits.length ? ` in ${hits.join(', ')}` : ''}`)
    if (hits.length) {
      failures.push(`${source} is preloaded for an anonymous visitor -> ${hits.join(', ')}`)
    }
  }
  if (gzip > gzipCeiling) {
    failures.push(`the page preloads ${gzip} B gzip, over the ${gzipCeiling} B ceiling, a jump only a heavy dependency or leaked admin code makes: find what grew before raising it`)
  }

  if (failures.length) {
    console.error('\nFAIL: an anonymous visitor\'s page preloads admin-only code, or more than its ceiling (#382).')
    for (const failure of failures) {
      console.error(`  ${failure}`)
    }
    return finish(1)
  }
  console.log('\nPASS: no admin-only code in an anonymous visitor\'s page preloads, under its ceiling.')
  return finish(0)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  finish(1)
})
