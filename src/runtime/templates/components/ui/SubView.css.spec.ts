// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const compiled = readFileSync(fileURLToPath(new URL('../../assets/cwa.css', import.meta.url)), 'utf8').replace(/\s+/g, ' ')
const source = readFileSync(fileURLToPath(new URL('./SubView.vue', import.meta.url)), 'utf8')

function keyframes(name: string) {
  const start = compiled.indexOf(`@keyframes ${name} {`)
  expect(start).toBeGreaterThan(-1)
  return compiled.slice(start, compiled.indexOf('} }', start) + 3)
}

describe('a sub-view\'s motion in the compiled cwa.css (#709)', () => {
  const animations = [...source.matchAll(/animate-\[([\w-]+)_/g)].map(match => match[1]!)

  test('animates the detail opening and the list returning', () => {
    expect(animations).toEqual(['cwa-sub-view-back', 'cwa-sub-view-in'])
  })

  test.each(['cwa-sub-view-in', 'cwa-sub-view-back'])('%s never fades its view, so picking a component in Add a component never shows an empty body while the detail arrives', (name) => {
    expect(keyframes(name)).toContain('translateX(')
    expect(keyframes(name)).not.toContain('opacity')
  })
})
