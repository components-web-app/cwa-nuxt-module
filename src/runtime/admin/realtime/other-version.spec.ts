import { describe, expect, test } from 'vitest'
import { otherVersionNote, otherVersionPart, publishOverLiveConfirm } from './other-version'

const SAM = { user: { id: '/users/sam', name: 'Sam' }, isSelf: false }
const ALEX = { user: { id: '/users/alex', name: 'Alex' }, isSelf: false }
const JO = { user: { id: '/users/jo', name: 'Jo' }, isSelf: false }
const ME = { user: { id: '/users/me', name: 'Me' }, isSelf: true }

describe('otherVersionNote (#855)', () => {
  test('says one person is editing the draft', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }], 'draft')).toBe('Sam is editing the draft')
  })

  test('says one person is editing the live version', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }], 'published')).toBe('Sam is editing the live version')
  })

  test('says one person has the live version open', () => {
    expect(otherVersionNote([{ ...SAM, state: 'selected' }], 'published')).toBe('Sam has the live version open')
  })

  test('says one person is editing when any of their windows is', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...SAM, state: 'selected' }], 'draft')).toBe('Sam is editing the draft')
  })

  test('names two people as in the draft', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...ALEX, state: 'selected' }], 'draft')).toBe('Sam and Alex are in the draft')
  })

  test('names three people with commas and and', () => {
    expect(otherVersionNote([{ ...SAM, state: 'editing' }, { ...ALEX, state: 'selected' }, { ...JO, state: 'editing' }], 'published')).toBe('Sam, Alex and Jo are in the live version')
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
    expect(otherVersionPart(false, 'published')).toBe('has the live version open')
  })
})

describe('publishOverLiveConfirm', () => {
  const confirmFor = (title: string, description: string) => ({ title, description, keep: 'Cancel', go: 'Publish', tone: 'accent' })

  test('asks nothing with nobody in the live version', () => {
    expect(publishOverLiveConfirm([])).toBeUndefined()
  })

  test('asks nothing when only your other window is in the live version', () => {
    expect(publishOverLiveConfirm([{ ...ME, state: 'editing' }])).toBeUndefined()
  })

  test('names one person editing the live version', () => {
    expect(publishOverLiveConfirm([{ ...SAM, state: 'editing' }])).toStrictEqual(confirmFor('Publish over Sam\'s changes?', 'Sam is editing the live version.'))
  })

  test('names one person with the live version open', () => {
    expect(publishOverLiveConfirm([{ ...SAM, state: 'selected' }])).toStrictEqual(confirmFor('Publish over Sam\'s changes?', 'Sam has the live version open.'))
  })

  test('names two people', () => {
    expect(publishOverLiveConfirm([{ ...SAM, state: 'editing' }, { ...ALEX, state: 'selected' }])).toStrictEqual(confirmFor('Publish over Sam and Alex\'s changes?', 'Sam and Alex are in the live version.'))
  })

  test('names three people with commas and and', () => {
    expect(publishOverLiveConfirm([{ ...SAM, state: 'editing' }, { ...ALEX, state: 'selected' }, { ...JO, state: 'selected' }])).toStrictEqual(confirmFor('Publish over Sam, Alex and Jo\'s changes?', 'Sam, Alex and Jo are in the live version.'))
  })

  test('calls someone with no name Someone', () => {
    expect(publishOverLiveConfirm([{ user: { id: '/users/x' }, isSelf: false, state: 'selected' }])).toStrictEqual(confirmFor('Publish over Someone\'s changes?', 'Someone has the live version open.'))
  })

  test('leaves your other window out beside someone else', () => {
    expect(publishOverLiveConfirm([{ ...ME, state: 'editing' }, { ...SAM, state: 'editing' }])).toStrictEqual(confirmFor('Publish over Sam\'s changes?', 'Sam is editing the live version.'))
  })

  test('reads Schedule on the button for a schedule, keeping the title and body', () => {
    expect(publishOverLiveConfirm([{ ...SAM, state: 'editing' }], 'Schedule')).toStrictEqual({ ...confirmFor('Publish over Sam\'s changes?', 'Sam is editing the live version.'), go: 'Schedule' })
  })

  test('counts one person once across their windows', () => {
    expect(publishOverLiveConfirm([{ ...SAM, state: 'selected' }, { ...SAM, state: 'editing' }])).toStrictEqual(confirmFor('Publish over Sam\'s changes?', 'Sam is editing the live version.'))
  })
})
