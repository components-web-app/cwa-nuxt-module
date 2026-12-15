import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const css = readFileSync(resolve(import.meta.dirname, '../runtime/templates/assets/cwa.css'), 'utf8')

function keyframe(name: string, edge: 'from' | 'to') {
  const keyframes = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1]
  return new RegExp(`${edge} \\{\\s*([^}]*?)\\s*\\}`).exec(keyframes ?? '')?.[1]
}

function animationRule(declaration: string) {
  const at = css.indexOf(`animation: ${declaration};`)
  const media = css.lastIndexOf('@media', at)
  return { found: at >= 0, media: css.slice(media, css.indexOf('{', media)) }
}

const SHEET = 'var(--cwa-duration-slow) cubic-bezier(0.32,0.72,0,1)'
const SCRIM = 'var(--cwa-duration-slow) ease-out'

describe('a phone bottom sheet slides in from wholly below the screen and back out (#461)', () => {
  test('it starts wholly below the screen and ends there', () => {
    expect(keyframe('cwa-sheet-in', 'from')).toBe('translate: 0 100%;')
    expect(keyframe('cwa-sheet-out', 'to')).toBe('translate: 0 100%;')
  })

  test.each([
    ['the sheet slides in', `cwa-sheet-in ${SHEET}`],
    ['the sheet slides out', `cwa-sheet-out ${SHEET}`],
    ['the scrim fades in', `cwa-line-in ${SCRIM}`],
    ['the scrim fades out', `cwa-fade-out ${SCRIM}`],
  ])('%s over the slow duration, only with motion allowed, holding no last frame once it ends', (_, declaration) => {
    const { found, media } = animationRule(declaration)

    expect(found).toBe(true)
    expect(media).toContain('prefers-reduced-motion: no-preference')
  })
})
