import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

const ROUNDS = process.argv.includes('--no-hoist-only')
  ? [{ name: 'no-hoist', hoist: false, strict: false }]
  : [{ name: 'default install', hoist: true, strict: true }, { name: 'no-hoist', hoist: false, strict: false }]

const APP_FILES = {
  'package.json': JSON.stringify({
    name: 'cwa-fresh-install-check',
    private: true,
    type: 'module',
    dependencies: {
      '@cwa/nuxt': '',
      '@nuxt/kit': '^4.6.0',
      'nuxt': '^4.6.0',
      'vue': '^3.5.41',
    },
    devDependencies: {
      'typescript': '^6.0.3',
      'vue-tsc': '3.3.11',
    },
  }, undefined, 2),
  'nuxt.config.ts': `export default defineNuxtConfig({
  extends: ['@cwa/nuxt/layer'],
  modules: ['@cwa/nuxt', './extension/module'],
  runtimeConfig: {
    public: { cwa: { apiUrl: 'https://localhost/_api', apiUrlBrowser: 'https://localhost/_api' } },
  },
  typescript: { typeCheck: false, strict: STRICT },
})
`,
  'tsconfig.json': JSON.stringify({ extends: './.nuxt/tsconfig.json' }, undefined, 2),
  'app/app.vue': `<template>
  <NuxtPage />
</template>
`,
  'server/api/cwa-server-fetch.get.ts': `import { createCwaServerFetch } from '@cwa/nuxt/server'

export default defineEventHandler(async (event) => {
  const fetch = createCwaServerFetch({ cookie: getRequestHeader(event, 'cookie') })
  let sentTo: string | undefined
  await fetch<{ '@id': string }>('/_api/me', {
    retry: 0,
    onRequestError: (context) => {
      sentTo = typeof context.request === 'string' ? context.request : context.request.url
    },
  }).catch(() => undefined)
  return { sentTo }
})
`,
}

const SERVER_FETCH_API_URL = 'https://api.invalid/_api'

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: 'pipe', encoding: 'utf8', ...options })
}

function pack(destination) {
  if (!existsSync(join(repoRoot, '.nuxt/tsconfig.json'))) {
    run('pnpm', ['run', 'dev:prepare'], { cwd: repoRoot, stdio: 'inherit' })
  }
  run('pnpm', ['pack', '--pack-destination', destination], { cwd: repoRoot })
  const tarball = readdirSync(destination).find(file => file.endsWith('.tgz'))
  if (!tarball) {
    throw new Error(`pnpm pack produced no tarball in ${destination}`)
  }
  return join(destination, tarball)
}

function minimumReleaseAgeExclude() {
  const workspace = readFileSync(join(repoRoot, 'pnpm-workspace.yaml'), 'utf8')
  const list = workspace.match(/^minimumReleaseAgeExclude:\n((?: {2}- .*\n)+)/m)
  return list ? `minimumReleaseAgeExclude:\n${list[1]}` : ''
}

function writeApp(appDir, tarball, hoist, strict) {
  mkdirSync(join(appDir, 'app'), { recursive: true })
  mkdirSync(join(appDir, 'server/api'), { recursive: true })
  for (const [file, contents] of Object.entries(APP_FILES)) {
    writeFileSync(join(appDir, file), contents.replace('"@cwa/nuxt": ""', `"@cwa/nuxt": "file:${tarball}"`).replace('STRICT', String(strict)))
  }
  cpSync(join(repoRoot, 'test/fixtures/cwa-extension'), join(appDir, 'extension'), { recursive: true })
  writeFileSync(join(appDir, 'pnpm-workspace.yaml'), `hoist: ${hoist}\nstrictDepBuilds: false\n${minimumReleaseAgeExclude()}`)
}

function build(appDir) {
  run('pnpm', ['install', '--no-frozen-lockfile'], { cwd: appDir })
  run('node', [join(appDir, 'node_modules/nuxt/bin/nuxt.mjs'), 'build'], { cwd: appDir })
  run('node', [join(appDir, 'node_modules/nuxt/bin/nuxt.mjs'), 'typecheck'], { cwd: appDir })
}

function checkExtension(appDir) {
  const buildDir = [join(appDir, '.nuxt'), join(appDir, 'node_modules/.cache/nuxt/.nuxt')].find(dir => existsSync(join(dir, 'cwa-component-names.ts')))
  if (!buildDir) {
    throw new Error('the build wrote no cwa-component-names.ts')
  }
  const read = file => readFileSync(join(buildDir, file), 'utf8')
  if (!read('cwa-component-names.ts').includes('"FixtureBadge": "FixtureBadge"')) {
    throw new Error('the fixture extension\'s FixtureBadge component is not a CWA component name')
  }
  if (!/"segment": "fixture"[\s\S]*"path": "orders"/.test(read('cwa-extension-areas.ts'))) {
    throw new Error('the fixture extension\'s admin area is not listed')
  }
}

async function checkServerEntry(appDir) {
  const port = String(30000 + Math.floor(Math.random() * 20000))
  const server = spawn('node', [join(appDir, '.output/server/index.mjs')], {
    cwd: appDir,
    env: { ...process.env, PORT: port, HOST: '127.0.0.1', NUXT_CWA_API_URL: SERVER_FETCH_API_URL },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const collect = (chunk) => {
    output += chunk
  }
  server.stdout.on('data', collect)
  server.stderr.on('data', collect)
  try {
    const until = Date.now() + 30000
    while (Date.now() < until) {
      if (server.exitCode !== null) {
        throw new Error(`the built server stopped at start:\n${output}`)
      }
      const answer = await fetch(`http://127.0.0.1:${port}/api/cwa-server-fetch`).catch(() => undefined)
      if (answer) {
        const body = await answer.json().catch(() => undefined)
        if (body?.sentTo !== `${SERVER_FETCH_API_URL}/me`) {
          throw new Error(`a server route importing @cwa/nuxt/server sent /_api/me to ${body?.sentTo}, not ${SERVER_FETCH_API_URL}/me (status ${answer.status}):\n${output}`)
        }
        return
      }
      await new Promise(done => setTimeout(done, 250))
    }
    throw new Error(`the built server never answered:\n${output}`)
  }
  finally {
    server.kill()
  }
}

function report(label, error) {
  const output = `${error.stdout || ''}${error.stderr || ''}`.trim()
  console.error(`\n✗ ${label}\n`)
  console.error(output || error.message)
}

const workDir = mkdtempSync(join(tmpdir(), 'cwa-fresh-install-'))
let failed = false

try {
  const tarball = pack(workDir)

  for (const round of ROUNDS) {
    const appDir = join(workDir, round.name.replace(/\W+/g, '-'))
    mkdirSync(appDir, { recursive: true })
    writeApp(appDir, tarball, round.hoist, round.strict)

    const started = Date.now()
    try {
      build(appDir)
      checkExtension(appDir)
      await checkServerEntry(appDir)
      console.log(`✓ ${round.name}: installs, builds and type-checks (${round.strict ? 'strict' : 'not strict'}) with no optional packages, an extension registered through cwa:build:extend and a server route using @cwa/nuxt/server (${Math.round((Date.now() - started) / 1000)}s)`)
    }
    catch (error) {
      failed = true
      report(`${round.name}: a fresh app could not install or build @cwa/nuxt`, error)
    }
  }
}
finally {
  rmSync(workDir, { recursive: true, force: true })
}

if (failed) {
  process.exit(1)
}

console.log('\nEvery shipped import resolves from a fresh install.')
console.log('`pnpm pack` rebuilt dist/ — run `pnpm run dev:prepare` to restore the stub build.')
