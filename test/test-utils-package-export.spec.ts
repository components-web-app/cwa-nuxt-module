import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const ENTRY = 'src/runtime/test-utils/index.ts'

function sourceOf(distFile: string) {
  return distFile.replace(/^\.\/dist\//, 'src/').replace(/\.d\.ts$|\.js$/, '.ts')
}

function valueImports(file: string): string[] {
  const code = readFileSync(join(repoRoot, file), 'utf8')
  return [...code.matchAll(/^(?:(?:import|export)(?!\s+type\s)[^'";]*?\sfrom|import)\s+['"]([^'"\n]+)['"]/gm)].map(match => match[1]!)
}

function packagesReachedFrom(entry: string) {
  const packages = new Set<string>()
  const seen = new Set<string>()
  const queue = [entry]
  for (let file = queue.shift(); file; file = queue.shift()) {
    if (seen.has(file)) {
      continue
    }
    seen.add(file)
    for (const specifier of valueImports(file)) {
      specifier.startsWith('.') ? queue.push(join(dirname(file), `${specifier}.ts`)) : packages.add(specifier)
    }
  }
  return { files: [...seen], packages: [...packages] }
}

describe('@cwa/nuxt/test-utils, the test kit an editor package\'s specs use in place of the module\'s internals', () => {
  test('the ./test-utils export gives the built entry and its declaration, which the build makes from the kit\'s entry', () => {
    const target = pkg.exports['./test-utils']

    expect(target).toEqual({ types: './dist/runtime/test-utils/index.d.ts', import: './dist/runtime/test-utils/index.js' })
    expect(sourceOf(target.types)).toBe(ENTRY)
    expect(sourceOf(target.import)).toBe(ENTRY)
    expect(pkg.typesVersions['*']['test-utils']).toEqual([target.types])
  })

  test('the entry exports the panel area, the doubles, the edit holds and a services registry, and nothing else', async () => {
    expect(Object.keys(await import('../src/runtime/test-utils')).sort()).toEqual([
      'CwaManagerPanelArea',
      'createCwaEditHolds',
      'createCwaFieldSaverDouble',
      'createCwaResourceModelDouble',
      'createCwaServices',
    ])
  })

  test('the kit needs no test runner, so an app installing @cwa/nuxt never needs Vitest or Vue Test Utils', () => {
    const { files, packages } = packagesReachedFrom(ENTRY)

    expect(files).toContain('src/runtime/test-utils/field-saver-double.ts')
    expect(packages.filter(name => !name.startsWith('#cwa/')).sort()).toEqual(['vue'])
  })

  test('no app or admin code imports the kit, so it never reaches an app\'s runtime or a visitor\'s page', () => {
    const src = join(repoRoot, 'src')
    const importers = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter(file => /\.(?:ts|vue)$/.test(file) && !/\.spec\.ts$/.test(file) && !file.startsWith('runtime/test-utils/'))
      .filter(file => /['"](?:#cwa|\.\.?(?:\/\.\.)*)\/(?:runtime\/)?test-utils['"/]/.test(readFileSync(join(src, file), 'utf8')))

    expect(importers).toEqual([])
  })
})
