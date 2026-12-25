import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outputDir = resolve(here, '../../playground/.output')
const manifestPath = resolve(outputDir, 'server/chunks/virtual/precomputed.mjs')
const chunkDir = resolve(outputDir, 'public/_nuxt')

const gzipCeiling = 160000

const forbidden = [
  { marker: 'Invalid DateTime', source: 'luxon' },
  { marker: 'InvalidXml', source: 'fast-xml-parser' },
  { marker: 'data-reka-date-field-segment', source: 'reka-ui' },
  { marker: 'OES_texture_half_float', source: 'core/ui/BackgroundParticles.vue' },
  { marker: 'CwaLayoutSecondary:[]', source: 'cwa-component-group-declarations' },
  { marker: 'last_event_id', source: 'api/mercure/mercure-client.ts' },
  { marker: 'content_health/delete', source: 'api/reports/orphaned-resource-requests.ts' },
  { marker: 'The page cache warm stopped before it finished', source: 'api/site/page-cache-warm.ts' },
  { marker: 'vuejs-confirm-dialog-root', source: 'vuejs-confirm-dialog' },
  { marker: 'The component being cloned no longer exists', source: 'admin/clone/clone-component.ts' },
  { marker: 'were saved to a new draft', source: 'admin/realtime/remote-changes.ts' },
  { marker: 'Real-time presence is turned off on the API', source: 'admin/realtime/presence.ts' },
  { marker: 'Collaborative editing unavailable', source: 'header/_parts/PresenceIndicator.vue' },
  { marker: 'cwa:z-peer-outline', source: 'resource-manager/_parts/PeerOutlines.vue' },
  { marker: 'draft-marker-tooltip', source: 'resource-manager/_parts/DraftMarkers.vue' },
  { marker: 'field-presence-flag', source: 'ui/FieldPresence.vue' },
  { marker: 'remote-change-accept', source: 'ui/RemoteChangeConflict.vue' },
  { marker: 'path:`/kit`', source: 'playground/app/pages/kit.vue, which is dev only' },
  { marker: 'cwa-fullscreen-dialog', source: 'core/ui/Toaster.vue' },
  { marker: 'The request could not be sent.', source: 'admin/saving/field-states.ts' },
  { marker: 'data-cwa-admin-icon', source: 'cwa-admin-resources' },
  { marker: 'did not answer with an assistant authorization request', source: 'api/auth/assistant-connections.ts' },
  { marker: 'Allow an assistant to use this site', source: 'layer/pages/_cwa/connect.vue' },
  { marker: 'Already in this group', source: 'resource-manager/_parts/AddComponentDialog.vue' },
  { marker: 'Formats and prices', source: 'cwa-extension-page-data' },
  { marker: 'Introduction Content', source: 'cwa-page-data, the playground\'s NestedPageData.ts (#455)' },
]

async function readEntryChunks() {
  if (!existsSync(manifestPath)) {
    throw new Error(`No playground build at ${outputDir}. Run "pnpm run dev:build" first.`)
  }
  const manifest = (await import(manifestPath)).default
  const entryKey = Object.keys(manifest.dependencies).find(key => key.endsWith('nuxt/dist/app/entry.js'))
  if (!entryKey) {
    throw new Error('Could not find the Nuxt app entry in the client manifest')
  }
  const chunks = []
  for (const asset of Object.values(manifest.dependencies[entryKey].preload)) {
    if (asset.resourceType !== 'script') {
      continue
    }
    const file = resolve(chunkDir, asset.file)
    if (!existsSync(file)) {
      throw new Error(`Manifest references a missing chunk: ${asset.file}`)
    }
    chunks.push({ name: asset.name || asset.file, file, contents: readFileSync(file, 'utf8'), size: statSync(file).size })
  }
  return chunks
}

function main() {
  return readEntryChunks().then((chunks) => {
    const raw = chunks.reduce((total, chunk) => total + chunk.size, 0)
    const gzip = chunks.reduce((total, chunk) => total + gzipSync(chunk.contents, { level: 9 }).length, 0)
    console.log(`Entry modulepreload graph: ${chunks.length} chunks, ${raw} B raw, ${gzip} B gzip (ceiling ${gzipCeiling} B)`)

    const found = []
    for (const { marker, source } of forbidden) {
      const hits = chunks.filter(chunk => chunk.contents.includes(marker)).map(chunk => chunk.name)
      console.log(`  ${hits.length ? 'FOUND  ' : 'absent '} ${source} (${marker})${hits.length ? ` in ${hits.join(', ')}` : ''}`)
      if (hits.length) {
        found.push({ source, marker, hits })
      }
    }

    if (found.length) {
      console.error('\nFAIL: admin-only, error-only or lazily loaded code is in the entry chunk graph every visitor downloads (#331, #382).')
      for (const { source, hits } of found) {
        console.error(`  ${source} -> ${hits.join(', ')}`)
      }
      process.exit(1)
    }

    if (gzip > gzipCeiling) {
      console.error(`\nFAIL: the entry chunk graph is ${gzip} B gzip, over the ${gzipCeiling} B ceiling, a jump only a heavy dependency or leaked admin code makes: find what grew before raising it (#382).`)
      process.exit(1)
    }

    console.log('\nPASS: no admin-only, error-only or lazily loaded marker in the entry modulepreload graph, under its ceiling.')
  })
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
