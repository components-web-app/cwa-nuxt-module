import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setIndexable, setScheduledRouteLive, setSiteConfigFails, startStubApi } from './stub-api.mjs'

const apiPort = Number(process.env.E2E_API_PORT || 18314)
const appPort = Number(process.env.E2E_APP_PORT || 3314)
const serverEntry = resolve(dirname(fileURLToPath(import.meta.url)), '../../playground/.output/server/index.mjs')
const appBase = `http://127.0.0.1:${appPort}`

let stub
let app
let appLog = ''
let cleanedUp = false
let failures = 0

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

async function load(path) {
  const response = await fetch(`${appBase}${path}`, { redirect: 'manual', headers: { accept: 'text/html' } })
  await response.text()
  return {
    status: response.status,
    cacheControl: response.headers.get('cache-control'),
    surrogateKey: response.headers.get('surrogate-key'),
  }
}

async function loadRobots() {
  const page = await fetch(`${appBase}/real`, { headers: { accept: 'text/html' } })
  const html = await page.text()
  const robotsTxt = await (await fetch(`${appBase}/robots.txt`)).text()
  return {
    header: /noindex/.test(page.headers.get('x-robots-tag') ?? ''),
    meta: /<meta name="robots" content="[^"]*noindex/.test(html),
    robotsTxt: /^Disallow: \/$/m.test(robotsTxt),
  }
}

function expectRobots(label, robots, blocked) {
  check(label, Object.values(robots).every(value => value === blocked), JSON.stringify(robots))
}

function framePolicies(headers) {
  return (headers.get('content-security-policy') ?? '').split(',').map(policy => policy.trim()).filter(policy => policy && !policy.startsWith('script-src ')).join(', ')
}

async function loadFrameHeaders(path) {
  const response = await fetch(`${appBase}${path}`, { redirect: 'manual', headers: { accept: 'text/html' } })
  await response.text()
  return { csp: framePolicies(response.headers) || null, xfo: response.headers.get('x-frame-options') }
}

async function expectFraming(label, path, refused) {
  const headers = await loadFrameHeaders(path)
  const passed = refused
    ? headers.csp === 'frame-ancestors \'self\'' && headers.xfo === 'SAMEORIGIN'
    : headers.csp === null && headers.xfo === null
  check(label, passed, JSON.stringify(headers))
}

function check(label, passed, detail) {
  console.log(`${passed ? 'ok   ' : 'WRONG'} ${label}${detail ? `  ${detail}` : ''}`)
  if (!passed) {
    failures++
  }
}

function expectNotStored(label, response, expectedStatus) {
  const detail = `${expectedStatus} cache-control=${response.cacheControl} surrogate-key=${response.surrogateKey}`
  check(
    label,
    response.status === expectedStatus
    && !!response.cacheControl?.includes('no-store')
    && !!response.cacheControl?.includes('private')
    && response.surrogateKey === null,
    detail,
  )
}

function expectStored(label, response) {
  const detail = `cache-control=${response.cacheControl} surrogate-key=${response.surrogateKey}`
  check(
    label,
    response.status === 200
    && !!response.cacheControl?.includes('s-maxage=')
    && !!response.surrogateKey?.startsWith('cwa-html'),
    detail,
  )
}

async function main() {
  if (!existsSync(serverEntry)) {
    throw new Error(`No playground build at ${serverEntry}. Run "pnpm run dev:build" first.`)
  }
  await assertPortFree(apiPort)
  await assertPortFree(appPort)

  setScheduledRouteLive(false)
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

  console.log('#340 error pages must never be stored in a shared cache\n')

  expectStored('a live CWA page is stored and tagged', await load('/real'))
  const accented = await load('/%C5%82%C3%B3d%C5%BA')
  expectStored('a page with an accented path is stored (#572)', accented)
  check('its route is tagged in UTF-8, as the API purges it', Buffer.from(accented.surrogateKey ?? '', 'latin1').toString('utf8').split(', ').includes('/_api/_/routes//łódź'))
  expectNotStored('a URL with no route at all', await load('/nope-123'), 404)
  expectNotStored('a route that is not live yet', await load('/scheduled'), 404)
  expectNotStored('an API failure during the render', await load('/broken'), 500)
  expectNotStored('a page that throws on a route the API serves', await load('/e2e-broken-render'), 500)

  setScheduledRouteLive(true)
  expectStored('the same route once it goes live', await load('/scheduled'))

  console.log('\n#487 an extension\'s page cache rule keeps its page out of a shared cache\n')

  expectStored('a CWA page with no rule is stored', await load('/real'))
  expectNotStored('a CWA page an extension\'s route rule keeps out of the cache', await load('/fixture-basket'), 200)
  expectNotStored('the bare path of an extension\'s /** rule, which Nitro matches too', await load('/fixture-account'), 200)

  console.log('\n#619 the admin and the sign-in pages refuse framing by another site, and site pages are left alone\n')

  await expectFraming('the admin home', '/_cwa', true)
  await expectFraming('an admin page', '/_cwa/settings', true)
  await expectFraming('the app\'s own page at the sign-in path', '/login', true)
  await expectFraming('the forgotten password page', '/forgot-password', true)
  await expectFraming('the reset password page', '/reset-password/someone/token', true)
  await expectFraming('the email verification page', '/verify-email/someone/token', true)
  await expectFraming('the new email confirmation page', '/confirm-new-email/someone/new@example.com/token', true)
  await expectFraming('a CWA page', '/real', false)
  await expectFraming('an app\'s own page', '/static', false)

  console.log('\nthe page where an assistant is allowed is never framed, stored or named to another site\n')

  for (const path of ['/_cwa/connect?request=e2e', '/_cwa/connect/', '/_CWA/connect']) {
    const { status, headers } = await fetch(`${appBase}${path}`, { redirect: 'manual', headers: { accept: 'text/html' } })
    check(path, status === 200 && (headers.get('content-security-policy') ?? '').split(',').map(value => value.trim()).includes('frame-ancestors \'none\'') && headers.get('cache-control') === 'private, no-store' && headers.get('referrer-policy') === 'no-referrer' && !headers.has('surrogate-key'), `${status} csp=${headers.get('content-security-policy')} cache-control=${headers.get('cache-control')} referrer-policy=${headers.get('referrer-policy')}`)
  }
  const other = await fetch(`${appBase}/_cwa`, { headers: { accept: 'text/html' } })
  check('another admin page keeps its own headers', framePolicies(other.headers) === 'frame-ancestors \'self\'' && !other.headers.has('referrer-policy'), `csp=${other.headers.get('content-security-policy')} referrer-policy=${other.headers.get('referrer-policy')}`)

  console.log('\nsearch engines are blocked only by the stored setting\n')

  expectRobots('a site with the setting on, or never saved, can be indexed', await loadRobots(), false)
  setIndexable(false)
  expectRobots('a site with the setting off blocks search engines', await loadRobots(), true)
  setIndexable(true)
  setSiteConfigFails(true)
  expectRobots('a site whose settings cannot be read is never blocked', await loadRobots(), false)
  setSiteConfigFails(false)

  console.log(`\nwrong: ${failures}`)
  if (failures) {
    console.error('\nFAIL: a check above is wrong: a shared cache would store a page it must not (#340), the page where an assistant is allowed is not guarded, or the indexable setting is not followed.')
    return finish(1)
  }
  console.log('\nPASS: every error response was marked private, no-store and carried no surrogate key, and search engines follow the indexable setting.')
  return finish(0)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  finish(1)
})
