import { describe, expect, test } from 'vitest'
import { fadesFocusRingFromText } from '../../../../../../test/utils/focus-ring'
import { fieldBox, fieldDisabled, placeholderLook, segmentDisabled } from './field-looks'

describe('the field box (#461)', () => {
  test('its focus ring rests transparent, so its colour transition never starts from white', () => {
    expect(fadesFocusRingFromText(fieldBox.split(' '))).toBe(false)
    expect(fadesFocusRingFromText(fieldBox.split(' ').filter(name => name !== 'cwa:outline-transparent'))).toBe(true)
  })
})

describe('the disabled look (#461)', () => {
  test('a disabled field\'s value and placeholder are fg-disabled, never faded or in the placeholder colour', () => {
    const disabled = [...fieldDisabled.split(' '), segmentDisabled, placeholderLook(true)]

    expect(fieldDisabled.split(' ')).toContain('cwa:text-fg-disabled')
    expect(segmentDisabled).toBe('cwa:text-fg-disabled!')
    expect(placeholderLook(true)).toBe('cwa:placeholder:text-fg-disabled')
    for (const faded of ['cwa:opacity-50', 'cwa:text-muted-on-field', 'cwa:placeholder:text-muted-on-field', 'cwa:text-fg/40']) {
      expect(disabled).not.toContain(faded)
    }
  })

  test('an enabled field never uses the disabled colour', () => {
    expect(placeholderLook(false)).toBe('cwa:placeholder:text-muted-on-field')
    expect(placeholderLook(false)).not.toContain('fg-disabled')
  })
})
