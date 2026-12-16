import { describe, expect, test } from 'vitest'
import { drawsFocusRing, fadesFocusRingFromText } from '../../../../../../test/utils/focus-ring'
import { focusRing, focusRingInset, focusRingOnInfo } from './focus-ring'

const classes = (look: string) => look.split(' ')

describe('the focus rings (#461)', () => {
  test.each([['focusRing', focusRing], ['focusRingInset', focusRingInset], ['focusRingOnInfo', focusRingOnInfo]])('%s draws a 2px ring on keyboard focus and rests transparent, so a colour transition never starts from the text colour', (_name, look) => {
    expect(drawsFocusRing(classes(look))).toBe(true)
    expect(fadesFocusRingFromText([...classes(look), 'cwa:transition-colors'])).toBe(false)
  })

  test('the ring sits 2px outside the control, and the inset one 2px inside it, for a control in a clipped row or a tight grid', () => {
    expect(classes(focusRing)).toContain('cwa:focus-visible:outline-offset-2')
    expect(classes(focusRingInset)).toContain('cwa:focus-visible:-outline-offset-2')
  })

  test('the rings are the accent colour, and on an information popover the accent that shows on its dark surface', () => {
    expect(classes(focusRing)).toContain('cwa:focus-visible:outline-accent-fg')
    expect(classes(focusRingInset)).toContain('cwa:focus-visible:outline-accent-fg')
    expect(classes(focusRingOnInfo)).toContain('cwa:focus-visible:outline-accent-on-info')
  })
})
