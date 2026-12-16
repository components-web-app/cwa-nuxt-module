import { describe, expect, test } from 'vitest'
import { entryAuthor } from './change-history-values'
import { userWords } from './audit-log-values'
import { humanise, isDeletedUser } from './log-words'

describe('isDeletedUser', () => {
  test('is true only for the pseudonym the API gives a deleted user, sixteen hex digits, or a forgotten user', () => {
    expect(isDeletedUser('deleted-user-3f9a0c1d2e4b5a6f')).toBe(true)
    expect(isDeletedUser('forgotten-user')).toBe(true)
    expect(isDeletedUser('deleted-user-')).toBe(false)
    expect(isDeletedUser('deleted-user-bob')).toBe(false)
    expect(isDeletedUser('deleted-user-3f9a')).toBe(false)
    expect(isDeletedUser('deleted-user-3f9a0c1d2e4b5a6f0')).toBe(false)
    expect(isDeletedUser('my-deleted-user-3f9a0c1d2e4b5a6f')).toBe(false)
    expect(isDeletedUser(null)).toBe(false)
    expect(isDeletedUser(undefined)).toBe(false)
  })

  test.each([
    ['deleted-user-3f9a0c1d2e4b5a6f', true],
    ['forgotten-user', true],
    ['deleted-user-3f9a', false],
  ])('the security log and the change history agree on whether %s is a deleted user', (username, deleted) => {
    expect(userWords(username) === 'Deleted user').toBe(deleted)
    expect(entryAuthor({ user: { '@id': null, username }, agent: null }) === 'a deleted user').toBe(deleted)
  })
})

describe('humanise', () => {
  test('turns a camel, snake or kebab case name into a sentence', () => {
    expect(humanise('BlogArticleData')).toBe('Blog article data')
    expect(humanise('idle_timeout')).toBe('Idle timeout')
    expect(humanise('HTMLContent')).toBe('Html content')
    expect(humanise('sso-linked')).toBe('Sso linked')
  })
})
