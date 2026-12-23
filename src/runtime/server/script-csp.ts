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

export const NUXT_IMAGE_ERROR_HANDLER = 'this.setAttribute(\'data-error\', 1)'

function rendersNuxtImageHandler(html: string) {
  if (!html.includes('data-error')) {
    return false
  }
  const parser = new SAXParser()
  let found = false
  parser.on('startTag', ({ attrs }) => {
    found ||= attrs.some(({ name, value }) => name === 'onerror' && value === NUXT_IMAGE_ERROR_HANDLER)
  })
  parser.end(html)
  return found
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

const sha256 = (source: string) => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`

export function scriptSrcPolicy(html: string, sources: string[] = [], nonce?: string, ownHtml: string = html): string {
  const scripts = executedInlineScripts(ownHtml)
  const nonces = nonce ? [`'nonce-${nonce}'`] : []
  const handlers = rendersNuxtImageHandler(html) ? [`script-src-attr 'unsafe-hashes' ${sha256(NUXT_IMAGE_ERROR_HANDLER)}`] : []
  return [['script-src', '\'self\'', ...new Set([...sources, ...scripts.map(sha256)]), ...nonces].join(' '), ...handlers, 'object-src \'none\'', 'base-uri \'self\''].join('; ')
}
