import { createHash } from 'node:crypto'

const OPEN_TAG = /<script(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
const CLOSE_TAG = /<\/script[\s/>]/i
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g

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

function attributesOf(tag: string) {
  const attributes = new Map<string, string>()
  for (const [, name, double, single, bare] of tag.matchAll(ATTRIBUTE)) {
    const key = name!.toLowerCase()
    if (!attributes.has(key)) {
      attributes.set(key, double ?? single ?? bare ?? '')
    }
  }
  return attributes
}

function isExecutedInline(attributes: Map<string, string>) {
  if (attributes.has('src')) {
    return false
  }
  return EXECUTED_TYPES.has((attributes.get('type') ?? '').trim().toLowerCase())
}

export function executedInlineScripts(html: string): string[] {
  const scripts: string[] = []
  OPEN_TAG.lastIndex = 0
  let open: RegExpExecArray | null
  while ((open = OPEN_TAG.exec(html))) {
    const start = OPEN_TAG.lastIndex
    const close = html.slice(start).search(CLOSE_TAG)
    if (close === -1) {
      break
    }
    if (isExecutedInline(attributesOf(open[1]!))) {
      scripts.push(html.slice(start, start + close).replace(/\r\n?/g, '\n'))
    }
    OPEN_TAG.lastIndex = start + close
  }
  return scripts
}

export function scriptSrcPolicy(html: string, sources: string[] = []): string {
  const hashes = executedInlineScripts(html).map(source => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`)
  return ['script-src', '\'self\'', ...new Set([...sources, ...hashes])].join(' ')
}
