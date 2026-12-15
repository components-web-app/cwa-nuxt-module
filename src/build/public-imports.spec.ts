import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { publicImports } from './public-imports'

const imports: { name: string, from: string, type?: boolean }[] = publicImports(path => path)

describe('the auto-imports an app gets', () => {
  test.each(imports)('$name is exported by $from', ({ name, from, type }) => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', `${from}.ts`), 'utf8')

    expect(source).toMatch(type
      ? new RegExp(`^export (?:(?:type|interface) ${name}\\b|type \\{[^}]*\\b${name}\\b)`, 'm')
      : new RegExp(`^export (?:const|function) ${name}\\b`, 'm'))
  })

  test('every composable starts with useCwa, so none collides with an app\'s own or another module\'s', () => {
    const composables = imports.filter(({ name, type }) => !type && name.startsWith('use')).map(({ name }) => name)

    expect(composables).not.toEqual([])
    expect(composables.filter(name => !name.startsWith('useCwa'))).toEqual([])
  })

  test('the helpers beside them are only these, so an internal one is never an auto-import', () => {
    expect(imports.filter(({ name, type }) => !type && !name.startsWith('use')).map(({ name }) => name).sort()).toEqual(['cwaAdminRoute', 'defineCwaConfig', 'defineCwaPageData', 'onRemoteChange', 'withCollection', 'withFile'])
  })
})
