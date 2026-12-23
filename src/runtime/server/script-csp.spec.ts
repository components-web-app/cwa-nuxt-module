// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { NUXT_IMAGE_ERROR_HANDLER, executedInlineScripts, scriptSrcPolicy } from './script-csp'

const hash = (source: string) => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`

describe('the inline scripts a browser executes', () => {
  test.each([
    ['no type', '<script>a()</script>'],
    ['an empty type', '<script type="">a()</script>'],
    ['text/javascript', '<script type="text/javascript">a()</script>'],
    ['a JavaScript type in another case and with spaces', '<script type=" Application/JavaScript ">a()</script>'],
    ['a legacy JavaScript type', '<script type="text/jscript">a()</script>'],
    ['a module', '<script type="module">a()</script>'],
    ['a module in capitals', '<script type="MODULE">a()</script>'],
    ['an import map', '<script type="importmap">a()</script>'],
    ['speculation rules', '<script type="speculationrules">a()</script>'],
    ['an unquoted type', '<script type=module>a()</script>'],
    ['a single-quoted type', '<script type=\'module\'>a()</script>'],
    ['other attributes before the type', '<script data-x="a>b" nomodule type="text/javascript">a()</script>'],
    ['an upper-case tag', '<SCRIPT>a()</SCRIPT >'],
  ])('include a script with %s', (_, html) => {
    expect(executedInlineScripts(`<html><head>${html}</head></html>`)).toEqual(['a()'])
  })

  test.each([
    ['the Nuxt payload', '<script type="application/json" data-nuxt-data="nuxt-app" id="__NUXT_DATA__">[{"a":1}]</script>'],
    ['structured data', '<script type="application/ld+json">{"@context":"https://schema.org"}</script>'],
    ['a template', '<script type="text/template"><p>a()</p></script>'],
    ['a src script', '<script type="module" src="/_nuxt/entry.js" crossorigin></script>'],
    ['a src script with inline text, which the browser ignores', '<script src="/a.js">a()</script>'],
    ['an empty src, which never runs inline', '<script src>a()</script>'],
    ['a type that is not JavaScript, which a repeated type never overrides', '<script type="text/plain" TYPE="module">a()</script>'],
    ['a src after a quoted attribute holding a bracket', '<script data-x="1>2" src="/a.js">a()</script>'],
  ])('leave out %s', (_, html) => {
    expect(executedInlineScripts(`<html><head>${html}</head></html>`)).toEqual([])
  })

  test('keeps the text exactly as written, including whitespace and markup-like text', () => {
    const source = '\n  window.__NUXT__={};window.__NUXT__.config={a:"<b>é"}\n'
    expect(executedInlineScripts(`<body><script>${source}</script></body>`)).toEqual([source])
  })

  test('reads line endings as the browser does, which turns CR LF and CR into LF before running the script', () => {
    expect(executedInlineScripts('<script>a()\r\nb()\rc()</script>')).toEqual(['a()\nb()\nc()'])
  })

  test('finds every script in the page, in order, and does not read a script tag inside one as a new script', () => {
    expect(executedInlineScripts('<head><script>a()</script><script type="application/json">{}</script></head><body><script>b("<script>")</script><script type="module">c()</script></body>'))
      .toEqual(['a()', 'b("<script>")', 'c()'])
  })

  test('does not take a tag that only starts with script as a script', () => {
    expect(executedInlineScripts('<scripts>a()</scripts><script>b()</script>')).toEqual(['b()'])
  })

  test.each([
    ['an attribute value', '<meta name="description" content="x <script>alert(1)</script>">'],
    ['a single-quoted attribute value', '<meta name="description" content=\'x <script>alert(1)</script>\'>'],
    ['a comment', '<!-- <script>alert(1)</script> -->'],
    ['a title', '<title><script>alert(1)</script></title>'],
    ['a textarea', '<textarea><script>alert(1)</script></textarea>'],
    ['a style element', '<style><script>alert(1)</script></style>'],
    ['noscript', '<noscript><script>alert(1)</script></noscript>'],
    ['a template', '<template><script>alert(1)</script></template>'],
    ['a template inside a template', '<template><template></template><script>alert(1)</script></template>'],
  ])('never hashes script text inside %s, which the browser never runs', (_, html) => {
    expect(executedInlineScripts(`<html><head>${html}</head><body><script>real()</script></body></html>`)).toEqual(['real()'])
  })

  test('does not hash a script with no end tag, which the browser never runs', () => {
    expect(executedInlineScripts('<script>a()</script><script>b()')).toEqual(['a()'])
  })
})

const rest = '; object-src \'none\'; base-uri \'self\''

describe('the script-src policy of a page', () => {
  test('allows the site itself and the hash of each executed inline script, once each', () => {
    const html = '<script>a()</script><script type="application/json">{}</script><script type="module" src="/entry.js"></script><script>b()</script><script>a()</script>'
    expect(scriptSrcPolicy(html)).toBe(`script-src 'self' ${hash('a()')} ${hash('b()')}${rest}`)
  })

  test('hashes the UTF-8 bytes of the script', () => {
    expect(scriptSrcPolicy('<script>t("é—😀")</script>')).toBe(`script-src 'self' 'sha256-VJiQrE96ZnYS9Kqlw3kG98x2+4fStG08KKd2IABEFoo='${rest}`)
  })

  test('adds a nonce after the hashes, for a script the edge adds to the page later', () => {
    expect(scriptSrcPolicy('<script>a()</script>', ['https://cdn.example'], 'n0nce')).toBe(`script-src 'self' https://cdn.example ${hash('a()')} 'nonce-n0nce'${rest}`)
  })

  test('adds the sources a site lists after its own', () => {
    expect(scriptSrcPolicy('<script>a()</script>', ['https://analytics.example', '\'wasm-unsafe-eval\'']))
      .toBe(`script-src 'self' https://analytics.example 'wasm-unsafe-eval' ${hash('a()')}${rest}`)
  })

  test('allows no plugins and no base URL from another site', () => {
    expect(scriptSrcPolicy('<p>a</p>').split('; ').slice(1)).toEqual(['object-src \'none\'', 'base-uri \'self\''])
  })

  test('hashes only the scripts of the HTML it is told is the page\'s own, when given one', () => {
    expect(scriptSrcPolicy('<script>a()</script><div><script>page()</script></div>', [], undefined, '<script>a()</script>')).toBe(`script-src 'self' ${hash('a()')}${rest}`)
  })

  test('is only the site itself on a page with no inline scripts', () => {
    expect(scriptSrcPolicy('<p>a</p>')).toBe(`script-src 'self'${rest}`)
  })
})

describe('inline event handlers on a page', () => {
  const handler = 'this.setAttribute(\'data-error\', 1)'
  const allowed = `; script-src-attr 'unsafe-hashes' ${hash(handler)}`

  test.each([
    ['as written', `<img src="/a.png" onerror="this.setAttribute('data-error', 1)">`],
    ['escaped as Vue renders it on the server', '<img src="/a.png" onerror="this.setAttribute(&#39;data-error&#39;, 1)">'],
  ])('allows @nuxt/image\'s server-rendered error handler on a page that has one (%s), by its hash alone, without changing script-src', (_, html) => {
    expect(scriptSrcPolicy(`<script>a()</script>${html}`)).toBe(`script-src 'self' ${hash('a()')}${allowed}${rest}`)
  })

  test.each([
    ['another handler', '<img src="/a.png" onerror="alert(1)">'],
    ['the same text with more after it', `<img src="/a.png" onerror="this.setAttribute('data-error', 1); x()">`],
    ['the same text on another event', `<img src="/a.png" onclick="this.setAttribute('data-error', 1); x()">`],
  ])('never allows any other inline handler: %s', (_, html) => {
    expect(scriptSrcPolicy(html)).toBe(`script-src 'self'${rest}`)
  })

  test('adds nothing for a page without that handler, even when its text is on the page', () => {
    expect(scriptSrcPolicy(`<p>this.setAttribute('data-error', 1)</p><img src="/a.png">`)).toBe(`script-src 'self'${rest}`)
  })

  test.each(['NuxtImg.vue', 'NuxtPicture.vue'])('allows the handler @nuxt/image\'s %s renders on the server', (file) => {
    const source = readFileSync(fileURLToPath(new URL(`../../../playground/node_modules/@nuxt/image/dist/runtime/components/${file}`, import.meta.url)), 'utf8')
    expect(source).toContain(`import.meta.server ? { onerror: ${JSON.stringify(NUXT_IMAGE_ERROR_HANDLER)} } : {}`)
    expect(NUXT_IMAGE_ERROR_HANDLER).toBe(handler)
  })
})
