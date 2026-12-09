import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { startStubApi } from './stub-api.mjs'

const fixture = fileURLToPath(new URL('../fixtures/app-pages', import.meta.url))
const apiPort = 45551
const appPort = 45552
const apiUrl = `http://127.0.0.1:${apiPort}/_api`
const appBase = `http://127.0.0.1:${appPort}`
const ROOT = 'id="cwa-root-layout"'
const appRule = process.env.E2E_APP_LAYOUT_RULE

let stub
let app
let browser
let appLog = ''
let failures = 0
const apiRequests = []

function check(label, passed, detail = '') {
  console.log(`${passed ? 'ok   ' : 'WRONG'} ${label}${passed ? '' : ` ${detail}`}`)
  if (!passed) {
    failures++
  }
}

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
  throw new Error('The app pages fixture did not start.')
}

async function get(path) {
  apiRequests.length = 0
  const response = await fetch(`${appBase}${path}`, { headers: { accept: 'text/html' } })
  const html = (await response.text()).replace(/<script[\s\S]*?<\/script>/g, '')
  return { status: response.status, html, cacheControl: response.headers.get('cache-control'), tags: response.headers.get('surrogate-key'), asked: apiRequests.filter(path => !path.includes('/site_config_parameters')) }
}

async function checkServerRender() {
  const layoutOf = ({ html }) => [html.includes(ROOT) && 'root', ...['default', 'mine'].map(name => html.includes(`nuxt layout ${name}`) && name)].filter(Boolean).join('+') || 'none'
  const unnamed = appRule ?? 'root'
  for (const [path, text, layout] of [
    ['/plain', 'plain page', unnamed],
    ['/from-module', 'module page', unnamed],
    ['/mine', 'mine page', 'mine'],
    ['/bare', 'bare page', 'none'],
    ['/parent', 'index page', unnamed],
    ['/parent/child', 'child page', 'mine'],
    ['/login', 'name="username"', unnamed],
  ]) {
    const page = await get(path)
    check(`${path} renders in layout ${layout}`, page.status === 200 && page.html.includes(text) && layoutOf(page) === layout, `${page.status} ${layoutOf(page)}`)
    check(`${path} asks the API for nothing and is not given cache headers`, !page.asked.length && !page.cacheControl && !page.tags, JSON.stringify([page.asked, page.cacheControl, page.tags]))
  }

  const shell = await get('/shell')
  check('a page naming a CWA layout renders inside it and loads only that layout', shell.html.includes('shell page') && (!!appRule || shell.html.includes('cwa layout')) && shell.asked.length === 1 && shell.asked[0] === '/_api/_/layouts/e2e', JSON.stringify(shell.asked))
  check('and is tagged with that layout', !!shell.tags?.includes('/_api/_/layouts/e2e-layout') && !shell.tags.includes('/_/pages/'), shell.tags)

  const override = await get('/fixture-basket')
  check('an app page that opts in renders its path\'s CWA page in its own layout', override.html.includes('override page') && override.html.includes('cwa page') && layoutOf(override) === 'mine', layoutOf(override))
  check('and is cached with the page\'s tags', !!override.tags?.includes('/_api/_/pages/e2e-page'), override.tags)

  const real = await get('/real')
  check('a CWA page keeps the CWA root layout', real.status === 200 && real.html.includes('cwa page') && layoutOf(real) === 'root', `${real.status} ${layoutOf(real)}`)
  for (const path of ['/unknown', '/one/two/three/four/five/six']) {
    const missing = await get(path)
    check(`${path} asks the API and is a 404 that is never stored`, missing.status === 404 && missing.asked.includes(`/_api/_/routes/${path}`) && missing.cacheControl === 'private, no-store', `${missing.status} ${missing.cacheControl} ${missing.asked}`)
    check(`${path}'s error page is in layout ${path === '/unknown' ? 'root' : unnamed}`, layoutOf(missing) === (path === '/unknown' ? 'root' : unnamed), layoutOf(missing))
  }
}

async function openBrowser() {
  browser = await chromium.launch()
  const context = await browser.newContext()
  await context.route(`${apiUrl}/**`, async (route) => {
    const headers = { 'access-control-allow-origin': appBase, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*' }
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    if (route.request().url().includes('slow-missing')) {
      await new Promise(resolve => setTimeout(resolve, 600))
    }
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), ...headers } }).catch(() => {})
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.errors = []
  page.on('pageerror', error => page.errors.push(error.message))
  return page
}

async function checkNavigation() {
  const page = await openBrowser()
  const shows = text => page.getByText(text, { exact: true }).waitFor()
  const gone = text => page.getByText(text, { exact: true }).waitFor({ state: 'detached' })
  const follow = name => page.getByRole('link', { name }).click()
  const scrollTo = top => page.evaluate(top => window.scrollTo(0, top), top)
  const scrolled = top => page.waitForFunction(top => Math.abs(window.scrollY - top) < 2, top)
  const step = async (label, run) => {
    const error = await run().then(() => undefined, error => error)
    check(label, !error, error?.message)
  }

  await page.goto(`${appBase}/real`)
  await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false)
  await step('from a CWA page to an app page: the CWA page and layout leave, and it opens at the top', async () => {
    await scrollTo(900)
    await page.evaluate(() => document.querySelector('a[href="/plain"]').click())
    await shows('plain page')
    await gone('cwa page')
    await gone('cwa layout')
    await scrolled(0)
  })
  await step('no CWA page is left for the page settings', async () => {
    const state = await page.evaluate(() => {
      const { resources } = window.useNuxtApp().$cwa
      return [resources.displayPageIri.value, resources.isLoading.value, resources.layoutIri.value]
    })
    if (state[0] || state[1] || state[2]) {
      throw new Error(JSON.stringify(state))
    }
  })
  await step('Back to the CWA page brings it and its layout back', async () => {
    await page.goBack()
    await shows('cwa page')
    await shows('cwa layout')
    await gone('plain page')
  })
  await step('to an app page in its own layout, where loading ends, and from there to a CWA page', async () => {
    await page.evaluate(() => {
      const nuxtApp = window.useNuxtApp()
      nuxtApp.hook('page:loading:start', () => {
        window.pageLoading = true
      })
      nuxtApp.hook('page:loading:end', () => {
        window.pageLoading = false
      })
      document.querySelector('a[href="/mine"]').click()
    })
    await shows('nuxt layout mine')
    await page.waitForFunction(() => window.pageLoading === false)
    await gone('cwa page')
    await follow('To real')
    await shows('cwa page')
    await shows('cwa layout')
    await gone('nuxt layout mine')
  })
  await step('Back between app pages restores the scroll position', async () => {
    await page.goto(`${appBase}/plain`)
    await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false)
    await scrollTo(900)
    await page.evaluate(() => window.useNuxtApp().$router.push('/mine'))
    await shows('mine page')
    await scrolled(0)
    await page.goBack()
    await shows('plain page')
    await scrolled(900)
  })
  await step('to a page that names a CWA layout', async () => {
    await follow('To shell')
    await shows('shell page')
    await shows('cwa layout')
  })
  await step('a CWA page that 404s after the visitor left for an app page never replaces it', async () => {
    await page.evaluate(() => {
      const router = window.useNuxtApp().$router
      return router.push('/slow-missing').then(() => router.push('/mine'))
    })
    await shows('mine page')
    await page.waitForTimeout(900)
    await shows('mine page')
  })
  await step('a URL that is nobody\'s page shows the 404', async () => {
    await follow('To missing')
    await page.waitForFunction(() => window.useNuxtApp().payload.error?.statusCode === 404)
  })
  await step('the login card takes the site\'s --cwa-sign-in-* properties and nothing else, and has the kit\'s values without them', async () => {
    await page.goto(`${appBase}/login`)
    await page.waitForFunction(() => window.useNuxtApp?.().isHydrating === false)
    const kitName = name => ['--cwa', 'color', name].join('-')
    const look = () => page.evaluate(({ surface, accent, white }) => {
      const card = document.querySelector('[data-testid="auth-card"]')
      const submit = card.querySelector('button[type="submit"]')
      const field = card.querySelector('input[name="username"]')
      return [getComputedStyle(card).getPropertyValue(surface), getComputedStyle(field).getPropertyValue(accent), getComputedStyle(submit).getPropertyValue(white), getComputedStyle(card).borderRadius].map(value => value.trim()).join(' | ')
    }, { surface: kitName('surface'), accent: kitName('accent'), white: kitName('white') })
    const before = await look()
    if (before !== '#1c1917 | #2563eb | #fff | 0px') {
      throw new Error(`unset: ${before}`)
    }
    await page.evaluate(name => document.body.style.setProperty(name, '#00ff00'), kitName('surface'))
    if (await look() !== before) {
      throw new Error('a kit token around the card changed it')
    }
    await page.evaluate(() => {
      const root = document.documentElement.style
      root.setProperty('--cwa-sign-in-surface', '#ffffff')
      root.setProperty('--cwa-sign-in-radius', '12px')
      root.setProperty('--cwa-sign-in-accent', '#7a1f2b')
      root.setProperty('--cwa-sign-in-on-accent', '#fef3c7')
    })
    const after = await look()
    if (after !== '#ffffff | #7a1f2b | #fef3c7 | 12px') {
      throw new Error(`set: ${after}`)
    }
  })
  check('no page error', !page.errors.length, page.errors.join('\n'))
}

async function main() {
  await assertPortFree(apiPort)
  await assertPortFree(appPort)
  stub = await startStubApi(apiPort)
  stub.on('request', request => apiRequests.push(new URL(request.url, 'http://stub').pathname))
  execFileSync('pnpm', ['exec', 'nuxi', 'build', fixture], { stdio: ['ignore', 'ignore', 'inherit'] })
  app = spawn(process.execPath, [`${fixture}/.output/server/index.mjs`], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(appPort), NUXT_CWA_API_URL: apiUrl, NUXT_PUBLIC_CWA_API_URL_BROWSER: apiUrl },
  })
  app.stdout.on('data', chunk => appLog += chunk)
  app.stderr.on('data', chunk => appLog += chunk)
  await waitForApp()
  await checkServerRender()
  if (!appRule) {
    await checkNavigation()
  }
  if (failures) {
    throw new Error(`${failures} wrong`)
  }
  console.log('PASS: an app\'s own pages keep their layout and ask the API for nothing unless they opt in.')
}

process.on('exit', () => app?.kill())
process.on('SIGINT', () => process.exit(130))
process.on('SIGTERM', () => process.exit(143))

main()
  .catch((error) => {
    process.exitCode = 1
    console.error(`FAIL: ${error.message}\n${appLog.slice(-4000)}`)
  })
  .finally(async () => {
    await Promise.all(browser?.contexts().map(context => context.unrouteAll({ behavior: 'ignoreErrors' })) ?? [])
    await browser?.close()
    app?.kill()
    stub?.closeAllConnections()
    stub?.close()
  })
