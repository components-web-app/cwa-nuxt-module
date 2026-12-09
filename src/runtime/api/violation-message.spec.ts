import { describe, expect, test } from 'vitest'
import { violationMessage } from './violation-message'

const BREACHED = 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d'
const TOO_SHORT = '9ff3fdc4-b214-49db-8718-39c315e33d45'

describe('a violation\'s message (#616)', () => {
  test('a password found in a data breach is known by its code and says what to do', () => {
    expect(violationMessage({ code: BREACHED, message: 'This password has been leaked in a data breach, it must not be used. Please use another password.' }))
      .toBe('This password has appeared in a data breach. Choose a different one.')
  })

  test('the breach code is enough, whatever the API\'s message or language', () => {
    expect(violationMessage({ code: BREACHED, message: 'Ce mot de passe a été divulgué.' })).toBe('This password has appeared in a data breach. Choose a different one.')
    expect(violationMessage({ code: BREACHED })).toBe('This password has appeared in a data breach. Choose a different one.')
  })

  test('the breach message without its code is shown as the API words it', () => {
    const message = 'This password has been leaked in a data breach, it must not be used. Please use another password.'

    expect(violationMessage({ message })).toBe(message)
  })

  test('a password too short is shown as the API words it', () => {
    expect(violationMessage({ code: TOO_SHORT, message: 'Use at least 12 characters.' })).toBe('Use at least 12 characters.')
  })

  test('a violation with no message says the value is not valid', () => {
    expect(violationMessage({ code: TOO_SHORT })).toBe('This value is not valid.')
    expect(violationMessage({ message: '' })).toBe('This value is not valid.')
  })
})
