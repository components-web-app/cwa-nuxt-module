import { readdirSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { dependencies, peerDependencies } from '../package.json'

const PROVIDED_BY_THE_APP = ['@cwa/nuxt', 'nuxt', 'nitropack', 'vue-router']

function importedPackages() {
  const src = resolve('src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(file => /\.(?:ts|vue)$/.test(file) && !/\.(?:spec|d)\.ts$/.test(file))
  const specifiers = files.flatMap(file => [...readFileSync(join(src, file), 'utf8').matchAll(/(?:^import |^(?:import|export|\}).* from |\bimport\()['"]([^'"\n]+)['"]/gm)].map(match => match[1]!))
  return [...new Set(specifiers
    .filter(specifier => /^(?:@[\w.-]+\/)?[a-z][\w.-]*(?:\/|$)/.test(specifier))
    .map(specifier => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')))]
    .filter(name => !builtinModules.includes(name))
}

describe('the packages an app installs with @cwa/nuxt', () => {
  test('every package src imports is declared, so it never resolves by luck (#273)', () => {
    const imported = importedPackages()

    expect(imported).toEqual(expect.arrayContaining(['vue', 'reka-ui', 'ofetch', 'lodash-es']))
    expect(imported.filter(name => !(name in dependencies) && !(name in peerDependencies) && !PROVIDED_BY_THE_APP.includes(name))).toEqual([])
  })

  test('the Nuxt SEO bundle is left to apps that want it, because the module requires only the SEO modules it uses', () => {
    expect(dependencies).not.toHaveProperty('@nuxtjs/seo')
  })
})
