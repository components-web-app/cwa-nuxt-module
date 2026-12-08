import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildNuxt, loadNuxt } from '@nuxt/kit'
import { startStubApi } from './stub-api.mjs'

const fixtures = fileURLToPath(new URL('../fixtures/layers', import.meta.url))
const site = join(fixtures, 'site')
const modules = join(site, 'node_modules')
const apiPort = 45541
const appPort = 45542
const appBase = `http://127.0.0.1:${appPort}`

let stub
let app
let log = ''

function expect(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
  console.log(`ok    ${message}`)
}

function equal(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}\n  expected ${JSON.stringify(expected)}\n  received ${JSON.stringify(actual)}`)
  }
  console.log(`ok    ${label}`)
}

function installTheme() {
  rmSync(modules, { recursive: true, force: true })
  const scope = join(modules, '.pnpm/@fixture+theme@1.0.0/node_modules/@fixture')
  const installed = join(scope, 'theme')
  cpSync(join(fixtures, 'theme'), installed, { recursive: true })
  cpSync(join(fixtures, 'parts'), join(scope, 'parts'), { recursive: true })
  mkdirSync(join(modules, '@fixture'), { recursive: true })
  symlinkSync(installed, join(modules, '@fixture/theme'), 'dir')
}

function assertPortFree(port) {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', () => reject(new Error(`Port ${port} is already in use.`)))
    server.once('listening', () => server.close(() => resolve()))
    server.listen(port, '127.0.0.1')
  })
}

function constantOf(source, name) {
  const start = source.indexOf('= ', source.indexOf(`export const ${name}`)) + 2
  const end = source.indexOf('\n}', start)
  return JSON.parse(source.slice(start, source[start + 1] === '}' ? start + 2 : end + 2))
}

async function checkTemplates() {
  const captured = []
  const write = process.stderr.write
  const writeOut = process.stdout.write
  const capture = (chunk) => {
    captured.push(String(chunk))
    return true
  }
  process.stderr.write = capture
  process.stdout.write = capture
  let nuxt
  try {
    nuxt = await loadNuxt({ cwd: site, dev: true, overrides: { _prepare: true, buildDir: join(modules, '.cache/layers-dev') } })
    await buildNuxt(nuxt)
  }
  finally {
    process.stderr.write = write
    process.stdout.write = writeOut
  }
  log = captured.join('')
  const read = file => nuxt.vfs[join(nuxt.options.buildDir, file)]

  const config = read('cwa-config.ts')
  const resources = constantOf(config, 'resourcesConfig')
  const uis = constantOf(config, 'uiConfig')
  equal(resources.Hero, {
    name: 'Site hero',
    managerTabs: ['CwaComponentHeroAdminContentTab', 'CwaComponentHeroAdminLinkTab', 'CwaComponentHeroAdminThemeTab'],
    ui: ['CwaComponentHeroUiPlain', 'CwaComponentHeroUiPrimary'],
    styles: { dark: { label: 'Dark', classes: 'base-dark' }, wide: { label: 'Widest', classes: 'site-wide' } },
  }, 'the site\'s config merges over base\'s through a theme file without one, with every layer\'s tabs and variants once')
  equal(uis.CwaComponentHeroUiPrimary, {
    name: 'Primary look',
    styles: { tall: { label: 'Tall', classes: 'base-tall' }, short: { label: 'Short', classes: 'theme-short' } },
  }, 'the theme\'s ui/Primary.vue merges over base\'s ui/primary.vue, and its styles replace the component\'s')
  equal(uis.CwaComponentHeroUiPlain, { name: 'Plain', styles: resources.Hero.styles }, 'a variant with no styles in any layer has the component\'s merged styles')
  equal(resources.Form, {
    name: 'Form',
    managerTabs: ['CwaComponentFormAdminBaseFormTab', 'CwaComponentFormAdminThemeFormTab', 'CwaComponentFormAdminSiteFormTab'],
    ui: ['CwaComponentFormUiContact'],
  }, 'the built-in Form has every layer\'s tabs and variants')
  equal([constantOf(config, 'layoutsConfig'), constantOf(config, 'pagesConfig')], [{ Primary: { name: 'Base layout' } }, { PrimaryPageTemplate: { name: 'Base page' } }], 'a theme\'s layout and page template keep base\'s names')

  const admin = read('cwa-admin-resources.ts')
  expect(/"Hero": \{ icon: "lucide:star", description: "What base says of a hero"/.test(admin), 'Hero keeps base\'s icon and description')
  expect(/"Card": \{ icon: "file:Card", image: preview1 \}/.test(admin) && /import preview1 from ".*theme\/app\/cwa\/components\/Card\/preview\.webp"/.test(admin) && admin.includes('M0 0h8'), 'Card has base\'s SVG icon and the theme\'s preview')

  expect(/"Banner": \{ icon: "file:Banner", image: preview0 \}/.test(admin) && /import preview0 from ".*base\/app\/assets\/banner\.webp"/.test(admin) && admin.includes('M0 4h8'), 'Banner has the theme\'s icon.svg over base\'s icon, and base\'s ~ image from base')

  const pageData = constantOf(read('cwa-page-data.ts'), 'pageDataConfig')
  const style = pageData.WineData.tabs[0].fields[0]
  expect(style.options[0].icon?.startsWith('<svg'), 'an installed theme\'s page data config imports its own list through ~, and its option has an icon (#455)')
  delete style.options[0].icon
  equal(pageData, {
    WineData: {
      name: 'Site wines',
      properties: { image: { label: 'Base image' }, html: { label: 'Description' } },
      tabs: [{ key: 'wine', label: 'Wine', fields: [{ field: 'style', kind: 'segmented', options: [{ label: 'A themed red', value: 'red' }], label: 'Style' }] }],
    },
  }, 'a page data class\'s config merges through the site, the theme and base, and the highest list of tabs wins (#455)')

  const groups = constantOf(read('cwa-component-group-declarations.ts'), 'componentGroupDeclarations')
  equal([groups.CwaPageBasePage, groups.CwaPagePrimaryPageTemplate, groups.CwaPageLanding].map(list => list?.map(({ reference }) => reference)), [['base-main'], ['theme-main'], ['parts-footer']], 'each layer\'s own ~ and packages are followed to the groups its templates declare')

  expect(/@fixture\/theme\/app\/cwa\/components\/ExtraBadge\/index\.vue replaces ExtraBadge from fixture-extra/.test(log), 'the build says which layer\'s file replaces an extension\'s component')

  expect(!/Components directory not found|NUXT_B3001/i.test(log), 'no warning about the layouts and pages folders the site does not have')
  expect(!log.includes('defineCwaConfig') && !log.includes('stranded component group'), 'no warning about a layer\'s valid files')

  const added = join(site, 'app/cwa/layouts/Added.vue')
  let restarted = false
  nuxt.hook('restart', () => {
    restarted = true
  })
  try {
    mkdirSync(dirname(added), { recursive: true })
    await nuxt.callHook('builder:watch', 'addDir', dirname(added))
    writeFileSync(added, '<template>\n  <div><slot /></div>\n</template>\n\n<script setup lang="ts">\ndefineCwaConfig({ name: \'Added layout\' })\n</script>\n')
    await nuxt.callHook('builder:watch', 'add', added)
    expect(read('cwa-config.ts').includes('Added layout') && read('components.plugin.mjs').includes('CwaLayoutAdded') && !restarted, 'the first file in a new app/cwa/layouts is picked up without a restart')
  }
  finally {
    rmSync(dirname(added), { recursive: true, force: true })
  }

  const wine = join(site, 'app/cwa/page-data/WineData/WineData.ts')
  const wineSource = readFileSync(wine, 'utf8')
  try {
    writeFileSync(wine, wineSource.replace('Site wines', 'Edited wines'))
    await nuxt.callHook('builder:watch', 'change', wine)
    expect(read('cwa-page-data.ts').includes('Edited wines'), 'an edit to a page data config is picked up')
    writeFileSync(wine, 'export default defineCwaPageData({')
    await nuxt.callHook('builder:watch', 'change', wine)
    expect(read('cwa-page-data.ts').includes('Edited wines'), 'a broken page data config keeps the last good one in development')
  }
  finally {
    writeFileSync(wine, wineSource)
  }

  const themed = join(nuxt.options._layers[1].config.rootDir, 'app/cwa/components/hero/ui')
  const primary = join(themed, 'Primary.vue')
  writeFileSync(primary, readFileSync(primary, 'utf8').replace('theme-short', 'theme-shorter'))
  await nuxt.callHook('builder:watch', 'change', primary)
  expect(read('cwa-styles.ts').includes('"theme-shorter"'), 'an edit to a layer\'s config is picked up')
  rmSync(join(themed, 'Plain.vue'))
  await nuxt.callHook('builder:watch', 'unlink', join(themed, 'Plain.vue'))
  expect(/base\/app\/cwa\/components\/Hero\/ui\/plain\.vue/.test(read('components.d.ts')) && read('cwa-config.ts').includes('"name": "Plain"'), 'deleting a theme\'s file brings base\'s back')
  await nuxt.close()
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
  throw new Error('The layers fixture did not start.')
}

async function checkBuild() {
  execFileSync('pnpm', ['exec', 'nuxi', 'build', site], { stdio: ['ignore', 'ignore', 'inherit'] })
  await assertPortFree(apiPort)
  await assertPortFree(appPort)
  stub = await startStubApi(apiPort)
  const apiUrl = `http://127.0.0.1:${apiPort}/_api`
  app = spawn(process.execPath, [join(site, '.output/server/index.mjs')], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(appPort), NUXT_CWA_API_URL: apiUrl, NUXT_PUBLIC_CWA_API_URL_BROWSER: apiUrl },
  })
  app.stdout.on('data', chunk => log += chunk)
  app.stderr.on('data', chunk => log += chunk)
  await waitForApp()

  const html = await (await fetch(`${appBase}/real`)).text()
  expect(html.includes('data-layout="theme"') && html.includes('data-page="theme"'), 'a page renders through the installed theme\'s layout and page template')

  const css = [html, ...readdirSync(join(site, '.output/public/_nuxt')).filter(file => file.endsWith('.css')).map(file => readFileSync(join(site, '.output/public/_nuxt', file), 'utf8'))].join('\n')
  expect(css.includes('--fixture-base') && css.match(/--fixture:\s*\w+/g)?.at(-1).endsWith('theme'), 'cwa-theme.css has base\'s theme.css, then the theme\'s over it')

  const clientDir = join(site, '.output/public/_nuxt')
  const chunks = readdirSync(clientDir).filter(file => file.endsWith('.js')).map(file => ({ file, code: readFileSync(join(clientDir, file), 'utf8') }))
  const having = marker => chunks.filter(({ code }) => code.includes(marker)).map(({ file }) => file)
  for (const shadowed of ['base hero', 'theme hero', 'base content tab', 'base primary hero']) {
    expect(!having(shadowed).length, `a replaced file is not in the build (${shadowed})`)
  }
  const linked = [...html.matchAll(/<(?:link|script)[^>]+(?:href|src)="[^"]*\/_nuxt\/([^"]+\.js)"/g)].map(([, file]) => file)
  expect(linked.length, 'the page links its scripts')
  for (const marker of ['base link tab', 'theme content tab', 'theme tab', 'site form tab', 'theme form tab', 'site hero', 'theme primary hero']) {
    const files = having(marker)
    expect(files.length === 1 && !linked.includes(files[0]), `its own chunk, which a visitor's page neither preloads nor prefetches (${marker})`)
  }
  const wineStyles = having('A themed red')
  expect(wineStyles.length && !wineStyles.some(file => linked.includes(file)), 'a page data config is in the admin\'s code only (#455)')
  const descriptions = having('What base says of a hero')
  expect(descriptions.length && !descriptions.some(file => linked.includes(file)), 'base\'s description is in the admin\'s code only')
}

async function main() {
  installTheme()
  await checkTemplates()
  installTheme()
  await checkBuild()
  console.log('\nPASS: a site, an installed theme and a base layer build as one (#563).')
}

main()
  .catch((error) => {
    process.exitCode = 1
    console.error(`FAIL: ${error.message}\n${log.slice(-4000)}`)
  })
  .finally(() => {
    app?.kill()
    stub?.closeAllConnections()
    stub?.close()
    process.exit()
  })
