import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { beforeAll, describe, expect, test } from 'vitest'

const folder = dirname(fileURLToPath(import.meta.url))
const files = readdirSync(folder).filter(name => name.endsWith('.ts') && !name.includes('.spec.'))

const PUBLIC_VALUE = /^(?:useCwa(?:[A-Z]\w*)?|defineCwa[A-Z]\w*|with[A-Z]\w*|onRemoteChange|cwaAdminRoute|CWA_EVENTS|CWA_PRIORITY|CwaActionRefused)$/

function declaredExports(file: string) {
  const source = ts.createSourceFile(file, readFileSync(join(folder, file), 'utf8'), ts.ScriptTarget.Latest)
  const values: string[] = []
  const types: string[] = []
  const exported = (node: ts.Node) => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(m => m.kind === ts.SyntaxKind.ExportKeyword)
  for (const node of source.statements) {
    if (ts.isExportAssignment(node)) {
      values.push('default')
    }
    else if (ts.isExportDeclaration(node)) {
      const names = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : []
      for (const element of names) {
        (node.isTypeOnly || element.isTypeOnly ? types : values).push(element.name.text)
      }
    }
    else if (exported(node)) {
      if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
        types.push(node.name.text)
      }
      else if (ts.isVariableStatement(node)) {
        values.push(...node.declarationList.declarations.map(d => d.name.getText(source)))
      }
      else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) && node.name) {
        values.push(node.name.text)
      }
    }
  }
  return { values: values.sort(), types: types.sort() }
}

const scanned = new Map<string, { values: string[], types: string[] }>()
let scannedFrom: string[] = []

beforeAll(async () => {
  const fromNuxt = createRequire(createRequire(import.meta.url).resolve('nuxt/package.json'))
  const { scanDirExports } = await import(pathToFileURL(fromNuxt.resolve('unimport')).href)
  const imports: { name: string, from: string, type?: boolean }[] = await scanDirExports([folder], { fileFilter: (file: string) => !file.includes('.spec.') })
  scannedFrom = [...new Set(imports.map(i => i.from))]
  for (const file of files) {
    const own = imports.filter(i => basename(i.from) === file)
    scanned.set(file, {
      values: own.filter(i => !i.type).map(i => i.name).sort(),
      types: own.filter(i => i.type).map(i => i.name).sort(),
    })
  }
})

describe('the public composables folder, whose every export an app gets as an auto-import', () => {
  test('holds the public composables', () => {
    expect(files).toContain('cwa.ts')
  })

  test.each(['cwa-resource', 'cwa-collection-pagination', 'cwa-query-bound-model'])('#cwa/composables/%s, which apps and themes import, is a public composable', (name) => {
    expect(files).toContain(`${name}.ts`)
  })

  test('nothing in a folder inside it is auto-imported', () => {
    expect(scannedFrom.filter(from => dirname(from) !== folder)).toEqual([])
    expect(existsSync(join(folder, 'internal'))).toBe(true)
  })

  test.each(files)('%s exports something', (file) => {
    const { values, types } = declaredExports(file)

    expect([...values, ...types]).not.toEqual([])
  })

  test.each(files)('%s is auto-imported as exactly what it exports, as Nuxt reads it', (file) => {
    expect(scanned.get(file)).toEqual(declaredExports(file))
  })

  test.each(files)('%s exports only values named as public CWA composables or helpers', (file) => {
    expect(scanned.get(file)!.values.filter(name => !PUBLIC_VALUE.test(name))).toEqual([])
  })
})
