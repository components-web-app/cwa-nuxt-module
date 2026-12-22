import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'

vi.mock('nitropack/runtime', () => ({ useRuntimeConfig: () => ({ public: {} }) }))

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const ENTRY = 'src/runtime/server/public.ts'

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
      if (specifier.startsWith('.')) {
        queue.push(join(dirname(file), `${specifier}.ts`))
      }
      else {
        packages.add(specifier)
      }
    }
  }
  return { files: [...seen], packages: [...packages] }
}

describe('@cwa/nuxt/server, the typed entry for an app or package\'s own server code', () => {
  test('the ./server export gives the built entry and its declaration, which the build makes from the server entry', () => {
    const target = pkg.exports['./server']

    expect(target).toEqual({ types: './dist/runtime/server/public.d.ts', import: './dist/runtime/server/public.js' })
    expect(sourceOf(target.types)).toBe(ENTRY)
    expect(sourceOf(target.import)).toBe(ENTRY)
    expect(pkg.typesVersions['*'].server).toEqual([target.types])
    expect(existsSync(join(repoRoot, ENTRY))).toBe(true)
  })

  test('the entry exports createCwaServerFetch', async () => {
    expect(Object.keys(await import('../src/runtime/server/public'))).toEqual(['createCwaServerFetch'])
  })

  test('reaches only plain packages and Nitro\'s runtime, through relative files, so no Nuxt app code or # alias goes into the server', () => {
    const { files, packages } = packagesReachedFrom(ENTRY)

    expect(files).toContain('src/runtime/server/cwa-server-fetch.ts')
    expect(packages.sort()).toEqual(['nitropack/runtime', 'ofetch', 'ufo'])
  })
})
