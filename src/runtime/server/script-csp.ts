// Builds a script-src policy that hashes a page's inline scripts.
import { createHash } from 'node:crypto'
import { SAXParser } from 'parse5-sax-parser'

const EXECUTED_TYPES = new Set([
  '',
  'module',
  'importmap',
  'speculationrules',
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
])

function isExecutedInline(attributes: Map<string, string>) {
  if (attributes.has('src')) {
    return false
  }
  return EXECUTED_TYPES.has((attributes.get('type') ?? '').trim().toLowerCase())
}

export function executedInlineScripts(html: string): string[] {
  const scripts: string[] = []
  const parser = new SAXParser()
  let templates = 0
  let script: string | undefined
  parser.on('startTag', ({ tagName, attrs, selfClosing }) => {
    if (tagName === 'template' && !selfClosing) {
      templates++
    }
    else if (tagName === 'script' && !templates && isExecutedInline(new Map(attrs.map(({ name, value }) => [name, value])))) {
      script = ''
    }
  })
  parser.on('text', ({ text }) => {
    if (script !== undefined) {
      script += text
    }
  })
  parser.on('endTag', ({ tagName }) => {
    if (tagName === 'template' && templates) {
      templates--
    }
    else if (tagName === 'script' && script !== undefined) {
      scripts.push(script)
      script = undefined
    }
  })
  parser.end(html)
  return scripts
}

export function scriptSrcPolicy(html: string, sources: string[] = [], nonce?: string): string {
  const hashes = executedInlineScripts(html).map(source => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`)
  const nonces = nonce ? [`'nonce-${nonce}'`] : []
  return `${['script-src', '\'self\'', ...new Set([...sources, ...hashes]), ...nonces].join(' ')}; object-src 'none'; base-uri 'self'`
}
