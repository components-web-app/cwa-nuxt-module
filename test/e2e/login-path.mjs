import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { setMaintenanceMode, startStubApi } from './stub-api.mjs'

const fixture = fileURLToPath(new URL('../fixtures/login-path', import.meta.url))
const apiPort = 45531
const appPort = 45532
const appBase = `http://127.0.0.1:${appPort}`
const form = 'name="username"'

let stub
let app
let appLog = ''

function assertPortFree(port) {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', () => reject(new Error(`Port ${port} is already in use.`)))
    server.once('listening', () => server.close(() => resolve()))
    server.listen(port, '127.0.0.1')
  })
}

async function waitForApp() {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch(`${appBase}/_cwa/healthcheck`)
      return
    }
    catch {
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }
  throw new Error('The login path fixture did not start.')
}

async function get(path, cookie) {
  const response = await fetch(`${appBase}${path}`, { redirect: 'manual', headers: { accept: 'text/html', ...(cookie ? { cookie } : {}) } })
  return { status: response.status, location: response.headers.get('location'), csp: (response.headers.get('content-security-policy') ?? '').split(',').map(policy => policy.trim()).filter(policy => policy && !policy.startsWith('script-src ')).join(', ') || null, xfo: response.headers.get('x-frame-options'), html: await response.text() }
}

function expect(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

async function startFixture(env) {
  execFileSync('pnpm', ['exec', 'nuxi', 'build', fixture], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } })
  await assertPortFree(appPort)
  const apiUrl = `http://127.0.0.1:${apiPort}/_api`
  app = spawn(process.execPath, [`${fixture}/.output/server/index.mjs`], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(appPort), NUXT_CWA_API_URL: apiUrl, NUXT_PUBLIC_CWA_API_URL_BROWSER: apiUrl },
  })
  app.stdout.on('data', chunk => appLog += chunk)
  app.stderr.on('data', chunk => appLog += chunk)
  await waitForApp()
}

async function main() {
  await assertPortFree(apiPort)
  stub = await startStubApi(apiPort)
  await startFixture({})

  const page = await get('/sign-in')
  expect(page.status === 200 && page.html.includes(form), `/sign-in answered ${page.status} without the sign-in form`)
  expect(page.csp === 'frame-ancestors \'self\'' && page.xfo === 'SAMEORIGIN', `/sign-in can be framed by another site: ${page.csp} ${page.xfo}`)
  const old = await get('/login')
  expect(old.status === 404 && !old.html.includes(form), `/login answered ${old.status}, so something is still there`)
  const site = await get('/real')
  expect(site.status === 200 && site.csp === null && site.xfo === null, `The CWA page /real answered ${site.status} refusing framing: ${site.csp} ${site.xfo}`)
  const forgot = await get('/forgot-password')
  expect(forgot.html.includes('href="/sign-in"') && !forgot.html.includes('href="/login"'), 'The forgotten password page does not link to /sign-in')
  const signedIn = await get('/sign-in?redirect=/real', 'cwa_auth=1; api_component=e2e')
  expect(signedIn.status === 302 && signedIn.location === '/real', `Someone signed in got ${signedIn.status} to ${signedIn.location} from /sign-in`)

  setMaintenanceMode(true)
  const closed = await get('/real')
  expect(closed.status === 503, `Maintenance mode is not on: /real answered ${closed.status}`)
  const open = await get('/sign-in')
  expect(open.status === 200 && open.html.includes(form), `In maintenance mode /sign-in answered ${open.status}, so an admin cannot sign in`)
  setMaintenanceMode(false)
  app.kill()
  await once(app, 'exit')
  await startFixture({ E2E_LOGIN_RULE_OFF: '1' })
  const off = await get('/sign-in?redirect=/real', 'cwa_auth=1; api_component=e2e')
  expect(off.status === 200 && off.html.includes(form), `With cwa-login off in the app's route rules, /sign-in answered ${off.status} to ${off.location}`)
  expect(off.xfo === 'DENY' && off.csp === 'frame-ancestors \'self\'', `The app's own X-Frame-Options for /sign-in did not win alone: ${off.csp} ${off.xfo}`)
  console.log('PASS: cwa.auth.loginPath moved the login page, its redirect, its links and its maintenance mode exception and its refusal to be framed, and an app\'s route rules turn the redirect off and replace a framing header.')
}

main()
  .catch((error) => {
    process.exitCode = 1
    console.error(`FAIL: ${error.message}\n${appLog.slice(-4000)}`)
  })
  .finally(() => {
    app?.kill()
    stub?.closeAllConnections()
    stub?.close()
  })
