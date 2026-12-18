// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const compiled = readFileSync(fileURLToPath(new URL('../../templates/assets/cwa.css', import.meta.url)), 'utf8').replace(/\s+/g, ' ')

describe('double-tap zoom in edit mode, in the compiled cwa.css', () => {
  test('a second quick tap to place the caret never zooms the page, which then lost the bar from the keyboard, while pinch zoom stays and a visitor\'s page is untouched', () => {
    expect(compiled).toContain(':where(html[data-cwa-editing], html[data-cwa-editing] *) { touch-action: manipulation; }')
  })

  test('sits in the base layer with no specificity, so a drag handle\'s own touch-action still wins', () => {
    const rule = compiled.indexOf(':where(html[data-cwa-editing]')
    expect(rule).toBeGreaterThan(-1)
    expect(compiled.slice(0, rule).match(/@layer (\w+) \{/g)?.at(-1)).toBe('@layer base {')
  })
})
