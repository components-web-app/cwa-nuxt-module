import { describe, expect, test } from 'vitest'
import { capitalise } from './text'

describe('capitalise', () => {
  test('capitalises only the first letter, for where a title starts', () => {
    expect(capitalise('blog article data')).toBe('Blog article data')
    expect(capitalise('FAQs')).toBe('FAQs')
  })
})
