// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { POPOVER_GAP } from './popover-gap'

const runtime = fileURLToPath(new URL('../../../../', import.meta.url))

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? vueFiles(join(directory, entry.name))
    : entry.name.endsWith('.vue') ? [join(directory, entry.name)] : [])
}

const placedByPointer = ['templates/components/core/ui/ResourceStack.vue']

describe('the gap between a popover and its trigger', () => {
  test('is 5px', () => {
    expect(POPOVER_GAP).toBe(5)
  })

  test('no popover, menu or select in the runtime hard-codes its own gap, so each stands POPOVER_GAP from its trigger', () => {
    const literal = vueFiles(runtime).flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return [...source.matchAll(/:?side-offset="(\d+)"/g)].map(([attribute]) => `${relative(runtime, file)} ${attribute}`)
    }).filter(entry => !placedByPointer.some(file => entry.startsWith(`${file} `)))

    expect(literal).toEqual([])
  })
})
