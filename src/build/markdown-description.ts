// Converts a component description's inline Markdown to the small, safe HTML the add component dialog shows.
import MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'

const SAFE_SCHEMES = ['http', 'https', 'mailto']
const SCHEME = /^([a-z][a-z\d+.-]*):/i

export interface MarkdownDescription {
  html: string
  text: string
}

function isSafeLink(href: string): boolean {
  if (/%(?:5c|[01][\da-f]|7f)/i.test(href)) {
    return false
  }
  const scheme = SCHEME.exec(href)?.[1]?.toLowerCase()
  return !scheme || SAFE_SCHEMES.includes(scheme)
}

const markdown = new MarkdownIt('zero', { html: false, breaks: true })
  .enable(['escape', 'backticks', 'emphasis', 'link', 'newline'])
markdown.validateLink = isSafeLink
markdown.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  const href = tokens[index]!.attrGet('href') ?? ''
  if (/^(?:https?:)?\/\//i.test(href)) {
    tokens[index]!.attrSet('target', '_blank')
    tokens[index]!.attrSet('rel', 'noopener noreferrer')
  }
  return self.renderToken(tokens, index, options)
}

function plainText(tokens: Token[]): string {
  return tokens.map(token => ['text', 'code_inline'].includes(token.type) ? token.content : token.type === 'softbreak' || token.type === 'hardbreak' ? ' ' : '').join('')
}

export function markdownDescription(source: string): MarkdownDescription {
  const paragraphs = source
    .replace(/\0/g, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map(paragraph => paragraph.split('\n').map(line => line.trim()).filter(Boolean).join('\n'))
    .filter(Boolean)
    .map(paragraph => markdown.parseInline(paragraph, {})[0]!)

  return {
    html: paragraphs.map(paragraph => `<p>${markdown.renderer.renderInline(paragraph.children ?? [], markdown.options, {}).replace(/<br>\n/g, '<br>')}</p>`).join(''),
    text: paragraphs.map(paragraph => plainText(paragraph.children ?? [])).join(' ').replace(/\s+/g, ' ').trim(),
  }
}
