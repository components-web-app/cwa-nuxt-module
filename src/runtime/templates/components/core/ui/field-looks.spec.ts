import { describe, expect, test } from 'vitest'
import { fadesFocusRingFromText } from '../../../../../../test/utils/focus-ring'
import { fieldBox } from './field-looks'

describe('the field box (#461)', () => {
  test('its focus ring rests transparent, so its colour transition never starts from white', () => {
    expect(fadesFocusRingFromText(fieldBox.split(' '))).toBe(false)
    expect(fadesFocusRingFromText(fieldBox.split(' ').filter(name => name !== 'cwa:outline-transparent'))).toBe(true)
  })
})
