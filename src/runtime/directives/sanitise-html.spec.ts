import { afterEach, describe, expect, test, vi } from 'vitest'
import { CWA_HTML_ALLOWLIST, sanitiseHtml } from '#cwa/directives/sanitise-html'

afterEach(() => {
  vi.unstubAllGlobals()
})

function reparsed(html: string) {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.innerHTML
}

describe('sanitiseHtml keeps rich text exactly as the editor stores it', () => {
  test.each([
    '<p>Plain text</p>',
    '<p>Fish &amp; Chips for 2&nbsp;people<br>on Daniel’s page</p>',
    '<h1>One</h1><h2>Two</h2><h3>Three</h3><h4>Four</h4><h5>Five</h5><h6>Six</h6>',
    '<p><strong>bold</strong> <b>b</b> <em>em</em> <i>i</i> <u>u</u> <s>s</s> <code>x &lt; y</code> H<sub>2</sub>O x<sup>2</sup></p>',
    '<ul><li><p>one</p></li><li><p>two</p></li></ul><ol start="3"><li>three</li></ol>',
    '<blockquote><p>quoted</p></blockquote><hr><pre><code class="language-js">const a = 1 &gt; 0</code></pre>',
    '<div class="callout"><span class="note">noted</span></div>',
    '<p><a href="/a" title="About us">about</a></p>',
    '<p><a href="https://example.com/a?b=1&amp;c=2#d" target="_blank" rel="noopener noreferrer nofollow">external</a></p>',
    '<p><a href="/about">relative</a> <a href="#top">hash</a> <a href="?page=2">query</a> <a href="mailto:hi@example.com">mail</a> <a href="tel:+441234567890">call</a> <a href="//example.com/x">scheme relative</a></p>',
    '<table><caption>Prices</caption><thead><tr><th colspan="2">Head</th></tr></thead><tbody><tr><td rowspan="1">a</td><td>b</td></tr></tbody><tfoot><tr><td>f</td><td>g</td></tr></tfoot></table>',
    '<p><img src="https://example.com/a.png" alt="An image" width="100" height="50%"> <img src="/files/b.jpg" alt=""></p>',
    '<section><p><abbr title="HyperText Markup Language">HTML</abbr> <cite>A book</cite> <mark>marked</mark> <small>small print</small> <del>old</del> <ins>new</ins></p><address>1 High Street</address></section>',
    '<dl><dt>Term</dt><dd>Definition</dd></dl>',
    '<p title="t">a</p><ul title="t"><li title="t">b</li></ul><h2 title="t">c</h2><blockquote title="t">d</blockquote><table title="t"><tbody><tr><td title="t">e</td></tr></tbody></table><span title="t">f</span><div title="t">g</div>',
    '<ol start="3" type="a"><li>a</li></ol><ol type="1"><li>b</li></ol><ol type="A"><li>c</li></ol><ol type="i"><li>d</li></ol><ol type="I"><li>e</li></ol>',
    '<table><colgroup span="2"><col span="1"><col></colgroup><tbody><tr><td>a</td></tr></tbody></table>',
    '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="pixel"> <img src="data:image/jpeg;base64,/9j/4AAQ"> <img src="data:image/gif;base64,R0lGODlh"> <img src="data:image/webp;base64,UklGRg+/"> <img src="data:image/avif;base64,AAAAIGZ0eXA="></p>',
    '<figure><img src="/a.png" alt="A" title="An image" loading="lazy"><figcaption>Caption</figcaption></figure><img src="/b.png" loading="eager">',
    '<table><thead><tr><th scope="col">A</th><th scope="colgroup">B</th></tr></thead><tbody><tr><th scope="row">C</th><td>d</td></tr><tr><th scope="rowgroup">E</th><td>f</td></tr></tbody></table>',
    '<p><a href=" HTTPS://example.com/\n">spaced</a> <a href="ht\ttps://example.com/">tab</a> <a href="/a&amp;b">ampersand in a path</a></p>',
    '',
  ])('%s', (html) => {
    expect(sanitiseHtml(html)).toBe(html)
  })
})

describe('sanitiseHtml keeps lang and dir on any allowed tag, so another language is announced and laid out correctly, as api-components-bundle#721 does (#726)', () => {
  test.each([
    ['<p lang="fr-CA" dir="rtl">a</p>', '<p lang="fr-CA" dir="rtl">a</p>'],
    ['<span lang="zh-Hant-TW" dir="AUTO">b</span><td lang="en" dir="Ltr">c</td>', '<span lang="zh-Hant-TW" dir="AUTO">b</span><td lang="en" dir="Ltr">c</td>'],
    ['<h2 lang="de">d</h2><li dir="rtl">e</li><img src="/a.png" lang="cy" dir="auto">', '<h2 lang="de">d</h2><li dir="rtl">e</li><img src="/a.png" lang="cy" dir="auto">'],
    ['<p lang="fr ca" dir="up">f</p>', '<p>f</p>'],
    ['<p lang=" en" dir="rtl ">g</p>', '<p>g</p>'],
    ['<p lang="toolongsubtag" dir="">h</p><p lang="en-" dir="ltr">i</p><p lang="-en">j</p><p lang="">k</p>', '<p>h</p><p dir="ltr">i</p><p>j</p><p>k</p>'],
    ['<p lang="x" onclick="alert(1)">l</p>', '<p lang="x">l</p>'],
  ])('%s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })
})

describe('sanitiseHtml removes everything outside the allow-list', () => {
  test.each([
    ['<p>a</p><script>alert(1)</script><p>b</p>', '<p>a</p><p>b</p>'],
    ['<SCRIPT SRC="https://example.com/x.js"></SCRIPT>', ''],
    ['<script>never closed <p>still script', ''],
    ['<p>a<style>p { color: red }</style>b</p>', '<p>ab</p>'],
    ['<style><img src=x onerror=alert(1)></style>', ''],
    ['<iframe src="https://example.com"></iframe><iframe srcdoc="<script>alert(1)</script>"></iframe>', ''],
    ['<object data="x.swf"><param name="a" value="b">fallback</object><embed src="x.swf">', ''],
    ['<textarea><img src=x onerror=alert(1)></textarea><title><b>t</b></title><noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>', '<img src="x">"&gt;'],
    ['<form action="/x"><input name="a" value="b"><button formaction="javascript:alert(1)">Go</button><select><option>o</option></select></form>', 'Go'],
    ['<template><img src=x onerror=alert(1)></template>', ''],
    ['<plaintext><p>everything after is text', ''],
    ['<xmp><img src=x onerror=alert(1)></xmp>', ''],
    ['<!-- a comment --><p>a</p><!--><p>b</p><!---><?php echo 1 ?><!doctype html>', '<p>a</p><p>b</p>'],
    ['<!-- never closed <p>a</p>', ''],
    ['<!-- closed oddly --!><p>a</p>', '<p>a</p>'],
  ])('%s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })

  test.each([
    ['<img src="/a.png" onerror="alert(1)">', '<img src="/a.png">'],
    ['<p ONCLICK="alert(1)" onmouseover=alert(1) class="a">x</p>', '<p class="a">x</p>'],
    ['<p/onclick=alert(1)>x</p>', '<p>x</p>'],
    ['<p style="position:fixed;inset:0" id="x" data-x="1" hidden>x</p>', '<p>x</p>'],
    ['<a href="/a" download ping="https://example.com" referrerpolicy="unsafe-url" target="frame">x</a>', '<a href="/a">x</a>'],
    ['<img src="/a.png" srcset="javascript:alert(1) 1x" usemap="#m" loading="lazy">', '<img src="/a.png" loading="lazy">'],
    ['<p class="a" class="b">x</p>', '<p class="a">x</p>'],
    ['<a href="javascript:alert(1)" href="/a">x</a>', '<a>x</a>'],
    ['<ol start="1e3" type="disc"><li value="2">x</li></ol>', '<ol><li>x</li></ol>'],
    ['<ol type="x" start="2"><li>x</li></ol><ol type="aa"><li>y</li></ol>', '<ol start="2"><li>x</li></ol><ol><li>y</li></ol>'],
    ['<table><colgroup span="x"><col span="2;x"></colgroup><tr><td>a</td></tr></table>', '<table><colgroup><col></colgroup><tr><td>a</td></tr></table>'],
    ['<p><img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="svg"></p>', '<p><img alt="svg"></p>'],
    ['<img src="data:Image/PNG;base64,iVBORw0KGgo=" alt="a">', '<img alt="a">'],
    ['<img src="data:image/png;charset=utf-8;base64,iVBORw0KGgo=" alt="a">', '<img alt="a">'],
    ['<img src="data:image/png,iVBORw0KGgo=" alt="a">', '<img alt="a">'],
    ['<img src="data:image/png;base64,iVBOR w0KGgo=" alt="a">', '<img alt="a">'],
    ['<img src="data:image/png;base64,iVBORw0KGgo===" alt="a">', '<img alt="a">'],
    ['<img src="data:image/bmp;base64,Qk0=" alt="a">', '<img alt="a">'],
    ['<td colspan="2;x">x</td>', '<td>x</td>'],
    ['<img src="/a.png" width="100px" height="calc(1px)">', '<img src="/a.png">'],
    ['<img src="/a.png" loading="auto">', '<img src="/a.png">'],
    ['<th scope="all">x</th>', '<th>x</th>'],
    ['<abbr data-x="1">x</abbr><figure id="f" style="color:red"><figcaption onclick="alert(1)">c</figcaption></figure>', '<abbr>x</abbr><figure><figcaption>c</figcaption></figure>'],
    ['<abbr title=\'say "hi"\' class=unquoted>x</abbr>', '<abbr title="say &quot;hi&quot;" class="unquoted">x</abbr>'],
  ])('attributes: %s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })

  test.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\0script:alert(1)',
    '\u0001javascript:alert(1)',
    'jav&#x61;script:alert(1)',
    'jav&#97;script:alert(1)',
    'jav&#0000097script:alert(1)',
    '&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1)',
    'javascript&colon;alert(1)',
    'javascript&#58;alert(1)',
    'javascript&#x3A;alert(1)',
    'java&Tab;script:alert(1)',
    'java&NewLine;script:alert(1)',
    'javascript&unknown;alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'file:///etc/passwd',
    'javascript\\:alert(1)',
  ])('a href of %j is removed', (href) => {
    const quoted = href.replace(/"/g, '&quot;')
    expect(sanitiseHtml(`<a href="${quoted}">x</a>`)).toBe('<a>x</a>')
    expect(sanitiseHtml(`<img src="${quoted}">`)).toBe('<img>')
  })

  test.each([
    'mailto:a@example.com',
    'tel:+44',
  ])('an img src of %j is removed', (src) => {
    expect(sanitiseHtml(`<img src="${src}">`)).toBe('<img>')
  })

  test('a data image is removed from a link, which the API never stores, though an image may show one', () => {
    expect(sanitiseHtml('<a href="data:image/png;base64,iVBORw0KGgo=">x</a>')).toBe('<a>x</a>')
  })

  test.each([
    ['<svg><script>alert(1)</script></svg><p>after</p>', '<p>after</p>'],
    ['<svg onload=alert(1)><a href="javascript:alert(1)"><text>x</text></a></svg>', ''],
    ['<svg/><p>after</p>', '<p>after</p>'],
    ['<math><mi xlink:href="javascript:alert(1)">x</mi></math><p>after</p>', '<p>after</p>'],
    ['<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>', ''],
    ['<svg><svg></svg><p>inside</p></svg><p>after</p>', '<p>after</p>'],
  ])('foreign content: %s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })

  test.each([
    ['<p>a < b and c > d</p>', '<p>a &lt; b and c &gt; d</p>'],
    ['<p>a <3 b</p>', '<p>a &lt;3 b</p>'],
    ['<p>x</p></div></article><p>y</p>', '<p>x</p><p>y</p>'],
    ['<p><strong>unclosed', '<p><strong>unclosed</strong></p>'],
    ['<p><em>a</p>b', '<p><em>a</em></p>b'],
    ['<img src="/a.png" onerror="alert(1)"', ''],
    ['<p title="never closed>x</p>', ''],
    ['</>x</ p>y', 'xy'],
    ['<p>a</p title="</p><script>alert(1)</script>">b', '<p>a</p>b'],
    ['<<script>script>alert(1)<</script>/script>', '&lt;/script&gt;'],
    ['<scr<script>ipt>alert(1)</script>', 'ipt&gt;alert(1)'],
    ['<a href="javascript:alert(1)"<p>x</p>', '<a>x</a>'],
    ['<p\n\tclass="a"\r\n>x</p>', '<p class="a">x</p>'],
    ['<br/><hr /><br></br>', '<br><hr><br>'],
  ])('malformed: %s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })
})

describe('heading ids', () => {
  test.each([
    ['<h2 id="ingredients">Ingredients</h2>', '<h2 id="ingredients">Ingredients</h2>'],
    ['<h1 id="a">a</h1><h3 id="b-2">b</h3><h4 id="c_3">c</h4><h5 id="D">d</h5><h6 id="e">e</h6>', '<h1 id="a">a</h1><h3 id="b-2">b</h3><h4 id="c_3">c</h4><h5 id="D">d</h5><h6 id="e">e</h6>'],
    ['<p id="intro">a</p><div id="x">b</div><a id="y" href="#z">c</a>', '<p>a</p><div>b</div><a href="#z">c</a>'],
    ['<h2 id="2nd">a</h2><h2 id="has space">b</h2><h2 id="">c</h2><h2 id="a.b">d</h2><h2 id="x&quot;onclick=&quot;y">e</h2>', '<h2>a</h2><h2>b</h2><h2>c</h2><h2>d</h2><h2>e</h2>'],
    [`<h2 id="${'a'.repeat(64)}">a</h2><h2 id="${'a'.repeat(65)}">b</h2>`, `<h2 id="${'a'.repeat(64)}">a</h2><h2>b</h2>`],
  ])('%s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })
})

describe('links that open a new window', () => {
  test.each([
    ['<a href="/a" target="_blank">x</a>', '<a href="/a" target="_blank" rel="noopener noreferrer">x</a>'],
    ['<a href="/a" target="_BLANK" rel="nofollow">x</a>', '<a href="/a" target="_BLANK" rel="nofollow noopener noreferrer">x</a>'],
    ['<a href="/a" rel="noreferrer" target="_blank">x</a>', '<a href="/a" rel="noreferrer noopener" target="_blank">x</a>'],
    ['<a href="/a" target="_self">x</a>', '<a href="/a" target="_self">x</a>'],
    ['<a href="/a" target="_blank" rel="">x</a>', '<a href="/a" target="_blank" rel="noopener noreferrer">x</a>'],
    ['<a href="/a" target="_blank" rel="opener">x</a>', '<a href="/a" target="_blank" rel="opener noopener noreferrer">x</a>'],
  ])('%s', (html, expected) => {
    expect(sanitiseHtml(html)).toBe(expected)
  })
})

describe('sanitiseHtml output', () => {
  const samples = [
    '<p>Fish &amp; Chips<br>for two</p><ul><li><a href="/a" target="_blank">a</a></li></ul>',
    '<p title=\'say "hi"\'>a < b & c</p><img src="/a.png" alt=x>',
    '<svg><p>x</p></svg><math><mi>y</mi></math><p>z</p>',
    '<a href="https://example.com/?a=1&b=2">q</a><table><tr><td>c</td></tr></table>',
  ]

  test.each(samples)('is parsed by the browser into nothing outside the allow-list: %s', (html) => {
    const output = sanitiseHtml(html)
    const template = document.createElement('template')
    template.innerHTML = output
    for (const element of template.content.querySelectorAll('*')) {
      const allowed = CWA_HTML_ALLOWLIST.elements[element.localName as keyof typeof CWA_HTML_ALLOWLIST.elements] as readonly string[] | undefined
      expect(allowed, element.localName).toBeDefined()
      for (const attribute of element.getAttributeNames()) {
        expect([...allowed!, ...CWA_HTML_ALLOWLIST.globalAttributes]).toContain(attribute)
      }
    }
  })

  test.each(samples)('does not change when sanitised again: %s', (html) => {
    const output = sanitiseHtml(html)
    expect(sanitiseHtml(output)).toBe(output)
  })

  test('well-formed output is what the browser serialises, so a hydrated page keeps its nodes', () => {
    const html = '<p class="a">Fish &amp; Chips 2&nbsp;people<br>x &lt; y</p><ul><li>a</li></ul><a href="/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">l</a>'
    expect(reparsed(sanitiseHtml(html))).toBe(sanitiseHtml(html))
  })

  test.each([
    ['unclosed tags, each followed by a stray closing tag', '<b></i>'.repeat(70_000), '<b>'.repeat(70_000) + '</b>'.repeat(70_000)],
    ['deeply nested tags, then stray closing tags', '<div>'.repeat(50_000) + '</p>'.repeat(62_500), '<div>'.repeat(50_000) + '</div>'.repeat(50_000)],
  ])('cleans 500 KB of %s quickly, so one saved text cannot stall the server for every visitor', (_, html, expected) => {
    const start = performance.now()
    const output = sanitiseHtml(html)
    const took = performance.now() - start

    expect(output === expected).toBe(true)
    expect(took).toBeLessThan(2000)
  })

  test('needs no DOM, so the server render and the browser give the same html', () => {
    vi.stubGlobal('document', undefined)
    vi.stubGlobal('window', undefined)
    vi.stubGlobal('DOMParser', undefined)

    expect(sanitiseHtml('<p onclick="x">a<script>b</script></p>')).toBe('<p>a</p>')
  })
})
