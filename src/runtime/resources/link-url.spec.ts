import { describe, expect, test } from 'vitest'
import { isLinkUrl, isOffSiteUrl } from './link-url'

describe('link URLs (#460)', () => {
  test.each(['/about', '/', '/a/b?c=1#d', 'https://example.com', 'http://example.com/path', 'HTTPS://Example.co.uk/x', 'https://localhost:3001'])('%s is a link URL', (value) => {
    expect(isLinkUrl(value)).toBe(true)
  })

  test.each(['about us', 'about', '//evil.com', 'https://', 'ftp://example.com', '/about us', '', null, undefined])('%s is not', (value) => {
    expect(isLinkUrl(value)).toBe(false)
  })

  test.each(['#top', '#', 'mailto:a@b.example', 'MAILTO:a@b.example', 'tel:+441234567890', `/${'a'.repeat(2047)}`])('%s is a link URL, as the bundle\'s link field accepts it (api-components-bundle#736)', (value) => {
    expect(isLinkUrl(value)).toBe(true)
  })

  test.each(['javascript:alert(1)', 'data:text/html,x', 'mailto:', 'tel:', '#a b', 'mailto:a b', `/${'a'.repeat(2048)}`])('%s is not, as the bundle refuses it', (value) => {
    expect(isLinkUrl(value)).toBe(false)
  })

  test('only a full http(s) address is off-site', () => {
    expect(isOffSiteUrl('https://example.com')).toBe(true)
    expect(isOffSiteUrl('/about')).toBe(false)
    expect(isOffSiteUrl('mailto:a@b.example')).toBe(false)
    expect(isOffSiteUrl('#top')).toBe(false)
  })
})
