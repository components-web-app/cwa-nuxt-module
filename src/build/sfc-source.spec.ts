// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { babelPlugins, createSfcReader } from './sfc-source'

describe('createSfcReader', () => {
  test('parses both scripts of a file, in source order, with the template', () => {
    const read = createSfcReader(() => `<template><div /></template>
<script lang="ts">
export const a: number = 1
</script>
<script setup lang="tsx">
const b = <div />
</script>`)

    const sfc = read('/app/A.vue')

    expect(typeof sfc).toBe('object')
    const { descriptor, programs } = sfc as Exclude<typeof sfc, string>
    expect(descriptor.template?.ast).toBeTruthy()
    expect(programs.map(program => program.body[0]!.type)).toEqual(['ExportNamedDeclaration', 'VariableDeclaration'])
  })

  test('a file that cannot be read says so', () => {
    expect(createSfcReader(() => undefined)('/app/Missing.vue')).toBe('could not be read')
  })

  test('a file whose SFC blocks are broken could not be parsed', () => {
    expect(createSfcReader(() => '<template><div></template')('/app/Broken.vue')).toBe('could not be parsed')
  })

  test('a file whose script is not valid for its lang could not be parsed', () => {
    expect(createSfcReader(() => '<script setup>\nconst a: number = 1\n</script>')('/app/Typed.vue')).toBe('could not be parsed')
  })

  test('reads and parses each file once, so the two scanners share one parse', () => {
    const readFile = vi.fn(() => '<script setup lang="ts">\nconst a = 1\n</script>')
    const read = createSfcReader(readFile)

    const first = read('/app/A.vue')
    const second = read('/app/A.vue')
    read('/app/B.vue')

    expect(second).toBe(first)
    expect(readFile.mock.calls).toEqual([['/app/A.vue'], ['/app/B.vue']])
  })

  test('a file that could not be read is not read again', () => {
    const readFile = vi.fn(() => undefined)
    const read = createSfcReader(readFile)

    read('/app/Missing.vue')
    read('/app/Missing.vue')

    expect(readFile).toHaveBeenCalledOnce()
  })
})

describe('babelPlugins', () => {
  test.each([
    ['ts', ['typescript']],
    ['tsx', ['typescript', 'jsx']],
    ['jsx', ['jsx']],
    [undefined, []],
  ])('a %s script parses with %j', (lang, plugins) => {
    expect(babelPlugins(lang)).toEqual(plugins)
  })
})
