import { describe, expect, test } from 'vitest'
import { otherVersionNote, otherVersionPart } from './other-version'

const SAM = { user: { id: '/users/sam', name: 'Sam' }, isSelf: false }
const ALEX = { user: { id: '/users/alex', name: 'Alex' }, isSelf: false }
const JO = { user: { id: '/users/jo', name: 'Jo' }, isSelf: false }
const ME = { user: { id: '/users/me', name: 'Me' }, isSelf: true }

describe('otherVersionNote (#855)', () => {
  test('says one person is editing the draft', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }], 'draft')).toBe('Sam is editing the draft')
  })

  test('says one person is editing the published version', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }], 'published')).toBe('Sam is editing the published version')
  })

  test('says one person has the published version open', () => {
    expect(otherVersionNote([{ ...SAM, state: 'selected' }], 'published')).toBe('Sam has the published version open')
  })

  test('says one person is editing when any of their windows is', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...SAM, state: 'selected' }], 'draft')).toBe('Sam is editing the draft')
  })

  test('names two people as in the draft', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...ALEX, state: 'selected' }], 'draft')).toBe('Sam and Alex are in the draft')
  })

  test('names three people with commas and and', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...ALEX, state: 'selected' }, { ...JO, state: 'editing' }], 'published')).toBe('Sam, Alex and Jo are in the published version')
  })

  test('says you\'re editing the draft in another window', () => {
    expect(otherVersionNote([{ ...ME, state: 'editing' }], 'draft')).toBe('You\'re editing the draft in another window')
  })

  test('says you have the draft open in another window', () => {
    expect(otherVersionNote([{ ...ME, state: 'selected' }], 'draft')).toBe('You have the draft open in another window')
  })

  test('puts your other window first beside someone else', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...ME, state: 'selected' }], 'draft')).toBe('You (other window) and Sam are in the draft')
  })

  test('counts one person once across their windows', () => {
    expect(otherVersionNote([{ ...SAM, state: 'selected' }, { ...SAM, state: 'selected' }], 'draft')).toBe('Sam has the draft open')
  })

  test('calls someone with no name Someone', () => {
    expect(otherVersionNote([{ user: { id: '/users/x' }, isSelf: false, state: 'selected' }], 'draft')).toBe('Someone has the draft open')
  })

  test('says nothing for nobody', () => {
    expect(otherVersionNote([], 'draft')).toBeUndefined()
  })
})

describe('otherVersionPart (#855)', () => {
  test('is what one person in a list is doing in the other version', () => {
    expect(otherVersionPart(true, 'draft')).toBe('editing the draft')
    expect(otherVersionPart(false, 'published')).toBe('has the published version open')
  })
})
