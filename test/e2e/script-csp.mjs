import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Window } from 'happy-dom'
import { startStubApi } from './stub-api.mjs'

const apiPort = Number(process.env.E2E_API_PORT || 18732)
const appPort = Number(process.env.E2E_APP_PORT || 3732)
const serverEntry = resolve(dirname(fileURLToPath(import.meta.url)), '../../playground/.output/server/index.mjs')
const appBase = `http://127.0.0.1:${appPort}`
const javaScriptTypes = ['', 'module', 'importmap', 'speculationrules', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript']

let stub
let app
let appLog = ''
let failures = 0

function cleanup() {
  if (app && app.exitCode === null && app.signalCode === null) {
    app.kill('SIGTERM')
  }
  stub?.closeAllConnections?.()
  stub?.close()
}

process.on('exit', cleanup)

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
    const status = await fetch(`${appBase}/_cwa/healthcheck`).then(response => response.status).catch(() => 0)
    if (status === 200) {
      return
    }
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error(`Playground server did not become ready on ${appBase}\n${appLog.slice(-4000)}`)
}

function check(label, passed, detail) {
  console.log(`${passed ? 'ok   ' : 'WRONG'} ${label}${detail ? `  ${detail}` : ''}`)
  if (!passed) {
    failures++
  }
}

function scriptsOf(html) {
  const window = new Window({ settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } })
  const document = new window.DOMParser().parseFromString(html, 'text/html')
  const scripts = [...document.querySelectorAll('script')].map(script => ({
    src: script.getAttribute('src'),
    type: (script.getAttribute('type') ?? '').trim().toLowerCase(),
    text: script.textContent,
  }))
  window.close()
  return scripts
}

async function load(path) {
  const response = await fetch(`${appBase}${path}`, { redirect: 'manual', headers: { accept: 'text/html' } })
  const html = await response.text()
  const policies = (response.headers.get('content-security-policy') ?? '').split(',').map(policy => policy.trim()).filter(Boolean)
  return { status: response.status, html, policies, surrogateKey: response.headers.get('surrogate-key') }
}

async function expectCovered(label, path, { status = 200, framed = false, appScripts = [] } = {}) {
  const page = await load(path)
  const scriptSrc = page.policies.filter(policy => policy.startsWith('script-src '))
  const directives = scriptSrc[0]?.split(';').map(directive => directive.trim()) ?? []
  const sources = directives[0]?.split(' ').slice(1) ?? []
  const scripts = scriptsOf(page.html)
  const executed = scripts.filter(script => script.src === null && javaScriptTypes.includes(script.type) && !appScripts.includes(script.text))
  const expected = [...new Set(executed.map(script => `'sha256-${createHash('sha256').update(script.text, 'utf8').digest('base64')}'`))]
  const hashes = sources.filter(source => source.startsWith('\'sha256-'))
  const entries = scripts.filter(script => script.src !== null && script.type === 'module')

  check(`${label}: answers ${status}`, page.status === status, String(page.status))
  check(`${label}: one script-src policy, starting with 'self'`, scriptSrc.length === 1 && sources[0] === '\'self\'', `${scriptSrc.length} script-src`)
  check(`${label}: allows no plugins and no base URL from another site`, directives.slice(1).join('; ') === 'object-src \'none\'; base-uri \'self\'', directives.slice(1).join('; '))
  check(`${label}: has inline scripts to cover`, executed.length > 0, `${executed.length}`)
  check(`${label}: every executed inline script is hashed, and nothing else`, expected.length === hashes.length && expected.every(hash => hashes.includes(hash)), `${hashes.length} hashes${expected.length === hashes.length ? '' : `, expected ${expected.length}`}`)
  const nonces = sources.filter(source => source.startsWith('\'nonce-'))
  check(`${label}: one nonce for scripts the edge adds, never written into the page`, nonces.length === 1 && /^'nonce-[A-Za-z0-9+/]{22}=='$/.test(nonces[0]) && !page.html.includes(nonces[0].slice(7, -1)), nonces.join(' '))
  check(`${label}: the JSON payload is not hashed`, scripts.some(script => script.type === 'application/json') && !scripts.filter(script => script.type === 'application/json').some(script => hashes.includes(`'sha256-${createHash('sha256').update(script.text, 'utf8').digest('base64')}'`)))
  check(`${label}: its entry module is served from the site itself`, entries.length > 0 && entries.every(script => script.src.startsWith('/') && !script.src.startsWith('//')), entries.map(script => script.src).join(' '))
  check(`${label}: ${framed ? 'keeps' : 'has no'} frame-ancestors policy beside it`, page.policies.includes('frame-ancestors \'self\'') === framed, page.policies.filter(policy => !policy.startsWith('script-src')).join(' | '))
  for (const text of appScripts) {
    check(`${label}: only the inline scripts Nuxt and its modules add are allowed (${text} is not)`, scripts.some(script => script.text === text) && !hashes.includes(`'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`))
  }
  return page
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
    env: { ...process.env, HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1', PORT: String(appPort), NITRO_PORT: String(appPort), NUXT_CWA_API_URL: apiUrl, NUXT_PUBLIC_CWA_API_URL_BROWSER: apiUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const capture = (chunk) => {
    appLog = (appLog + chunk.toString()).slice(-20000)
  }
  app.stdout.on('data', capture)
  app.stderr.on('data', capture)
  await waitForApp()

  console.log('#732 every rendered page allows its own inline scripts by hash, and nothing else inline\n')

  const cached = await expectCovered('a CWA page', '/real')
  check('a CWA page: the policy is sent with the HTML a shared cache stores', !!cached.surrogateKey?.startsWith('cwa-html'), cached.surrogateKey)
  const again = await load('/real')
  const withoutNonce = policies => policies.join().replace(/ 'nonce-[^']+'/, '')
  const nonceOf = policies => policies.join().match(/'nonce-[^']+'/)?.[0]
  check('a CWA page: the same page renders the same policy again, with a new nonce', withoutNonce(again.policies) === withoutNonce(cached.policies) && nonceOf(again.policies) !== nonceOf(cached.policies), `${nonceOf(cached.policies)} then ${nonceOf(again.policies)}`)
  await expectCovered('an app\'s own page', '/static')
  await expectCovered('a URL with no route, rendered by the error page', '/nope-123', { status: 404 })
  await expectCovered('an API failure during the render', '/broken', { status: 500 })
  await expectCovered('the sign-in page', '/login', { framed: true })
  await expectCovered('the admin', '/_cwa', { framed: true })
  await expectCovered('an app page with scripts of its own', '/e2e-page-scripts', { appScripts: ['window.e2ePageScript = 1', 'window.e2eTeleportScript = 1'] })

  console.log(`\nwrong: ${failures}`)
  cleanup()
  if (failures) {
    console.error('\nFAIL: a rendered page\'s script policy does not match its inline scripts (#732), so a browser would block a script or allow one it should not.')
    process.exit(1)
  }
  console.log('\nPASS: every rendered page\'s script-src policy lists exactly the hashes of its executed inline scripts.')
  process.exit(0)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  console.error(appLog.slice(-4000))
  cleanup()
  process.exit(1)
})
