// Sanitises HTML against the allow-list, without a DOM, so server and browser give the same result.
export const CWA_HTML_ALLOWLIST = {
  elements: {
    p: [], br: [], strong: [], b: [], em: [], i: [], u: [], s: [],
    a: ['href', 'target', 'rel'],
    ul: [], ol: ['start', 'type'], li: [], blockquote: [],
    h1: ['id'], h2: ['id'], h3: ['id'], h4: ['id'], h5: ['id'], h6: ['id'],
    code: [], pre: [], span: [], div: [], hr: [], sub: [], sup: [],
    table: [], caption: [], colgroup: ['span'], col: ['span'], thead: [], tbody: [], tfoot: [], tr: [],
    th: ['colspan', 'rowspan', 'scope'], td: ['colspan', 'rowspan'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    abbr: [], address: [], cite: [], dd: [], dl: [], dt: [], del: [], ins: [], mark: [], section: [], small: [],
    figure: [], figcaption: [],
  },
  globalAttributes: ['class', 'title', 'lang', 'dir'],
  hrefSchemes: ['http', 'https', 'mailto', 'tel'],
  srcSchemes: ['http', 'https'],
} as const

type AllowedElement = keyof typeof CWA_HTML_ALLOWLIST.elements

const VOID_ELEMENTS = new Set(['br', 'hr', 'img', 'col'])
const RAW_TEXT_ELEMENTS = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'textarea', 'title'])
const DROPPED_WITH_CONTENT = new Set(['svg', 'math', 'template', 'object', 'select', 'applet', 'frameset', 'head'])
const WHITESPACE = /[\t\n\f\r ]/

const NUMBER = /^\d+$/
const DIMENSION = /^\d+%?$/
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/
const ATTRIBUTE_VALUES: Record<string, (value: string) => boolean> = {
  href: value => isAllowedUrl(value, CWA_HTML_ALLOWLIST.hrefSchemes),
  src: value => DATA_IMAGE.test(value) || isAllowedUrl(value, CWA_HTML_ALLOWLIST.srcSchemes),
  target: value => /^_(?:blank|self|parent|top)$/i.test(value),
  start: value => NUMBER.test(value),
  type: value => /^[1aAiI]$/.test(value),
  span: value => NUMBER.test(value),
  colspan: value => NUMBER.test(value),
  rowspan: value => NUMBER.test(value),
  width: value => DIMENSION.test(value),
  height: value => DIMENSION.test(value),
  loading: value => /^(?:lazy|eager)$/.test(value),
  id: value => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value),
  scope: value => /^(?:row|col|rowgroup|colgroup)$/.test(value),
  lang: value => /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/.test(value),
  dir: value => /^(?:ltr|rtl|auto)$/i.test(value),
}

function isAllowedUrl(value: string, schemes: readonly string[]) {
  // eslint-disable-next-line no-control-regex
  const url = value.replace(/[\u0000-\u0020\u007F-\u009F]/g, '')
  const head = url.split(/[/?#]/, 1)[0]!
  if (head.includes('&')) {
    return false
  }
  const colon = head.indexOf(':')
  if (colon === -1) {
    return true
  }
  return schemes.includes(head.slice(0, colon).toLowerCase())
}

function escapeText(text: string) {
  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

interface Tag {
  name: string
  end: boolean
  selfClosing: boolean
  attributes: [string, string][]
}

class Tokens {
  position = 0
  constructor(readonly html: string) {}

  get done() {
    return this.position >= this.html.length
  }

  skipPast(marker: string) {
    const index = this.html.indexOf(marker, this.position)
    this.position = index === -1 ? this.html.length : index + marker.length
  }

  skipRawText(name: string) {
    const pattern = new RegExp(`</${name}[\\t\\n\\f\\r />]`, 'ig')
    pattern.lastIndex = this.position
    const match = pattern.exec(this.html)
    if (!match) {
      this.position = this.html.length
      return
    }
    this.position = match.index + 2
    this.tag(true)
  }

  text() {
    const next = this.html.indexOf('<', this.position + 1)
    const end = next === -1 ? this.html.length : next
    const text = this.html.slice(this.position, end)
    this.position = end
    return text
  }

  comment() {
    const html = this.html
    if (html.startsWith('!--', this.position + 1)) {
      this.position += 4
      if (html.startsWith('>', this.position) || html.startsWith('->', this.position)) {
        this.skipPast('>')
        return
      }
      const close = /--!?>/g
      close.lastIndex = this.position
      const match = close.exec(html)
      this.position = match ? match.index + match[0].length : html.length
      return
    }
    this.skipPast('>')
  }

  tag(end: boolean): Tag | undefined {
    const html = this.html
    let name = ''
    while (!this.done && !WHITESPACE.test(html[this.position]!) && html[this.position] !== '/' && html[this.position] !== '>') {
      name += html[this.position++]
    }
    const tag: Tag = { name: name.toLowerCase(), end, selfClosing: false, attributes: [] }
    while (!this.done) {
      const char = html[this.position]!
      if (WHITESPACE.test(char)) {
        this.position++
        continue
      }
      if (char === '/') {
        this.position++
        tag.selfClosing = html[this.position] === '>'
        continue
      }
      if (char === '>') {
        this.position++
        return tag
      }
      tag.selfClosing = false
      let attribute = html[this.position++]!
      while (!this.done && !WHITESPACE.test(html[this.position]!) && !'/>='.includes(html[this.position]!)) {
        attribute += html[this.position++]
      }
      while (!this.done && WHITESPACE.test(html[this.position]!)) {
        this.position++
      }
      let value = ''
      if (html[this.position] === '=') {
        this.position++
        while (!this.done && WHITESPACE.test(html[this.position]!)) {
          this.position++
        }
        const quote = html[this.position]
        if (quote === '"' || quote === '\'') {
          const close = html.indexOf(quote, this.position + 1)
          if (close === -1) {
            this.position = html.length
            return
          }
          value = html.slice(this.position + 1, close)
          this.position = close + 1
        }
        else {
          while (!this.done && !WHITESPACE.test(html[this.position]!) && html[this.position] !== '>') {
            value += html[this.position++]
          }
        }
      }
      tag.attributes.push([attribute.toLowerCase(), value])
    }
    return undefined
  }

  next(): Tag | string | undefined {
    const html = this.html
    if (html[this.position] !== '<') {
      return this.text()
    }
    const after = html[this.position + 1] ?? ''
    if (/[a-z]/i.test(after)) {
      this.position++
      return this.tag(false)
    }
    if (after === '/') {
      const first = html[this.position + 2] ?? ''
      if (/[a-z]/i.test(first)) {
        this.position += 2
        return this.tag(true)
      }
      if (first === '>') {
        this.position += 3
        return undefined
      }
      this.skipPast('>')
      return undefined
    }
    if (after === '!' || after === '?') {
      this.comment()
      return undefined
    }
    return this.text()
  }
}

function allowedAttributes(tag: Tag) {
  const allowed: readonly string[] = CWA_HTML_ALLOWLIST.elements[tag.name as AllowedElement]
  const kept: [string, string][] = []
  const seen = new Set<string>()
  for (const [name, value] of tag.attributes) {
    if (seen.has(name)) {
      continue
    }
    seen.add(name)
    if (!allowed.includes(name) && !(CWA_HTML_ALLOWLIST.globalAttributes as readonly string[]).includes(name)) {
      continue
    }
    const check = ATTRIBUTE_VALUES[name]
    if (check && !check(value)) {
      continue
    }
    kept.push([name, value])
  }
  const target = kept.find(([name]) => name === 'target')
  if (target && target[1].toLowerCase() === '_blank') {
    const rel = kept.find(([name]) => name === 'rel')
    const tokens = rel ? rel[1].toLowerCase().split(/[\t\n\f\r ]+/) : []
    const missing = ['noopener', 'noreferrer'].filter(token => !tokens.includes(token))
    if (rel) {
      rel[1] = [rel[1], ...missing].filter(Boolean).join(' ')
    }
    else {
      kept.push(['rel', missing.join(' ')])
    }
  }
  return kept.map(([name, value]) => ` ${name}="${value.replace(/"/g, '&quot;')}"`).join('')
}

export function sanitiseHtml(html: string): string {
  const tokens = new Tokens(html.replace(/\r\n?/g, '\n'))
  const open: string[] = []
  const counts = new Map<string, number>()
  let output = ''
  let dropping: { name: string, depth: number } | undefined

  while (!tokens.done) {
    const token = tokens.next()
    if (token === undefined) {
      continue
    }
    if (typeof token === 'string') {
      if (!dropping) {
        output += escapeText(token)
      }
      continue
    }
    if (!token.end && RAW_TEXT_ELEMENTS.has(token.name)) {
      tokens.skipRawText(token.name)
      continue
    }
    if (!token.end && token.name === 'plaintext') {
      break
    }
    if (dropping) {
      if (token.name === dropping.name && !(token.selfClosing && !token.end)) {
        dropping.depth += token.end ? -1 : 1
        if (dropping.depth === 0) {
          dropping = undefined
        }
      }
      continue
    }
    if (!token.end && DROPPED_WITH_CONTENT.has(token.name)) {
      if (!(token.selfClosing && (token.name === 'svg' || token.name === 'math'))) {
        dropping = { name: token.name, depth: 1 }
      }
      continue
    }
    if (!Object.hasOwn(CWA_HTML_ALLOWLIST.elements, token.name)) {
      continue
    }
    if (!token.end) {
      output += `<${token.name}${allowedAttributes(token)}>`
      if (!VOID_ELEMENTS.has(token.name)) {
        open.push(token.name)
        counts.set(token.name, (counts.get(token.name) ?? 0) + 1)
      }
      continue
    }
    if (!counts.get(token.name)) {
      continue
    }
    let name: string
    do {
      name = open.pop()!
      counts.set(name, counts.get(name)! - 1)
      output += `</${name}>`
    } while (name !== token.name)
  }
  while (open.length) {
    output += `</${open.pop()}>`
  }
  return output
}
