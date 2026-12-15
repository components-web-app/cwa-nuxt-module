import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'

const root = join(import.meta.dirname, '..')
const scanned = ['src/runtime/templates/components', 'src/layer', 'src/tailwind', 'playground/app']
const sources = /\.(?:vue|ts|css)$/
const hoverOutline = 'src/runtime/templates/components/main/admin/resource-manager/_parts/HoverOutline.vue'
const dashed = /\b(?:dashed|dotted)\b|line-dash/

function filesUnder(path: string): string[] {
  if (!statSync(path).isDirectory()) {
    return [path]
  }
  return readdirSync(path).flatMap(entry => filesUnder(join(path, entry)))
}

function offences(file: string) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line, index) => dashed.test(line) ? [`${relative(root, file)}:${index + 1}`] : [])
}

describe('only the hover outline draws a dashed line', () => {
  test('no other kit, admin or layer source uses a dashed or dotted line, or the line-dash token', () => {
    const files = scanned
      .flatMap(path => filesUnder(join(root, path)))
      .filter(file => sources.test(file) && !file.endsWith('.spec.ts'))

    expect(files.length).toBeGreaterThan(0)
    expect(offences(join(root, hoverOutline))).toHaveLength(1)
    expect(files.filter(file => relative(root, file) !== hoverOutline).flatMap(offences)).toEqual([])
  })
})
