import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { contrastRatio, resolveKitColour } from '../../src/tailwind/kit-tokens'
import type { KitColour, KitTheme } from '../../src/tailwind/kit-tokens'

type Specificity = [number, number, number]

interface Condition { kind: 'media' | 'supports' | 'container', query: string }

interface Declaration { property: string, value: string, important: boolean }

interface Rule { selectors: string[], declarations: Declaration[], conditions: Condition[], layer: number, order: number }

interface Candidate { rule: Rule, declaration: Declaration, index: number }

interface Context { selectors?: string[], conditions: Condition[], layer: number, layerName: string }

export interface PanelInk { what: string, colour: string, ratio: number, min: number }

const UNLAYERED = Number.POSITIVE_INFINITY

const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter'])

const SELECTOR_LIST_PSEUDO_CLASSES = new Set(['is', 'not', 'has', 'matches'])

const TOKEN = /^var\(--cwa-color-([\w-]+)\)$/

const INHERITS = new Set(['inherit', 'currentcolor', 'unset'])

function readUntil(text: string, start: number, stops: string): number {
  let depth = 0
  let quote = ''
  for (let i = start; i < text.length; i++) {
    const char = text[i]!
    if (char === '\\') {
      i++
    }
    else if (quote) {
      if (char === quote) {
        quote = ''
      }
    }
    else if (depth === 0 && stops.includes(char)) {
      return i
    }
    else if (char === '"' || char === '\'') {
      quote = char
    }
    else if (char === '(' || char === '[') {
      depth++
    }
    else if (char === ')' || char === ']') {
      depth--
    }
  }
  return text.length
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let start = 0
  while (start <= text.length) {
    const end = readUntil(text, start, separator)
    parts.push(text.slice(start, end).trim())
    start = end + 1
  }
  return parts.filter(Boolean)
}

function skipBlock(text: string, open: number): number {
  let depth = 0
  let i = open
  while (i < text.length) {
    const end = readUntil(text, i, '{}')
    if (end >= text.length) {
      return end
    }
    depth += text[end] === '{' ? 1 : -1
    if (depth === 0) {
      return end + 1
    }
    i = end + 1
  }
  return text.length
}

function nestSelectors(parents: string[] | undefined, selectors: string[]): string[] {
  if (!parents) {
    return selectors
  }
  return parents.flatMap(parent => selectors.map(selector => selector.includes('&') ? selector.replaceAll('&', parent) : `${parent} ${selector}`))
}

function parseDeclaration(text: string): Declaration | undefined {
  const colon = text.indexOf(':')
  if (colon < 1) {
    return undefined
  }
  const raw = text.slice(colon + 1).trim()
  const important = /!\s*important$/i.test(raw)
  return { property: text.slice(0, colon).trim().toLowerCase(), value: raw.replace(/\s*!\s*important$/i, ''), important }
}

function parseRules(source: string): Rule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  const layers: string[] = []
  let anonymousLayers = 0
  const layerRank = (name: string) => {
    if (!layers.includes(name)) {
      layers.push(name)
    }
    return layers.indexOf(name)
  }

  const parseBlock = (start: number, context: Context): number => {
    let pending: Declaration[] = []
    const take = (prelude: string) => {
      const declaration = prelude && !prelude.startsWith('@') ? parseDeclaration(prelude) : undefined
      if (declaration) {
        pending.push(declaration)
      }
    }
    const flush = () => {
      if (pending.length && context.selectors) {
        rules.push({ selectors: context.selectors, declarations: pending, conditions: context.conditions, layer: context.layer, order: rules.length })
      }
      pending = []
    }
    let i = start
    while (i < text.length) {
      const end = readUntil(text, i, '{};')
      const prelude = text.slice(i, end).trim()
      const stop = text[end]
      if (stop !== '{' && stop !== ';') {
        take(prelude)
        flush()
        return end + 1
      }
      if (stop === ';') {
        if (prelude.startsWith('@layer')) {
          splitTopLevel(prelude.slice('@layer'.length), ',').forEach(name => layerRank(context.layerName + name))
        }
        take(prelude)
        i = end + 1
        continue
      }
      flush()
      const atRule = /^@([\w-]+)\s*([\s\S]*)$/.exec(prelude)
      if (!atRule) {
        i = parseBlock(end + 1, { ...context, selectors: nestSelectors(context.selectors, splitTopLevel(prelude, ',')) })
        continue
      }
      const [, name, query] = atRule
      if (name === 'media' || name === 'supports' || name === 'container') {
        i = parseBlock(end + 1, { ...context, conditions: [...context.conditions, { kind: name, query: query!.trim() }] })
      }
      else if (name === 'layer') {
        const layerName = `${context.layerName}${query!.trim() || `anonymous-${anonymousLayers++}`}`
        i = parseBlock(end + 1, { ...context, layer: layerRank(layerName), layerName: `${layerName}.` })
      }
      else {
        i = skipBlock(text, end)
      }
    }
    flush()
    return text.length
  }

  parseBlock(0, { conditions: [], layer: UNLAYERED, layerName: '' })
  return rules
}

function readIdentifier(selector: string, start: number): number {
  let i = start
  while (i < selector.length && (/[\w-]/.test(selector[i]!) || selector[i] === '\\' || selector.charCodeAt(i) > 127)) {
    i += selector[i] === '\\' ? 2 : 1
  }
  return i
}

function compareSpecificity(a: Specificity, b: Specificity) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

function specificityOf(selector: string): Specificity {
  const specificity: Specificity = [0, 0, 0]
  const addHighest = (list: string) => {
    const highest = splitTopLevel(list, ',').map(specificityOf).sort(compareSpecificity).at(-1)
    highest?.forEach((value, index) => {
      specificity[index as 0 | 1 | 2] += value
    })
  }
  let i = 0
  while (i < selector.length) {
    const char = selector[i]!
    if (char === '#') {
      specificity[0]++
      i = readIdentifier(selector, i + 1)
    }
    else if (char === '.') {
      specificity[1]++
      i = readIdentifier(selector, i + 1)
    }
    else if (char === '[') {
      specificity[1]++
      i = readUntil(selector, i + 1, ']') + 1
    }
    else if (char === ':') {
      const isElement = selector[i + 1] === ':'
      const nameStart = i + (isElement ? 2 : 1)
      i = readIdentifier(selector, nameStart)
      const name = selector.slice(nameStart, i).toLowerCase()
      let args = ''
      if (selector[i] === '(') {
        const close = readUntil(selector, i + 1, ')')
        args = selector.slice(i + 1, close)
        i = close + 1
      }
      if (isElement || LEGACY_PSEUDO_ELEMENTS.has(name)) {
        specificity[2]++
      }
      else if (SELECTOR_LIST_PSEUDO_CLASSES.has(name)) {
        addHighest(args)
      }
      else if (name !== 'where') {
        specificity[1]++
        if (/^nth-(?:last-)?child$/.test(name) && args.includes(' of ')) {
          addHighest(args.slice(args.indexOf(' of ') + 4))
        }
      }
    }
    else if (/[a-z_\\]/i.test(char) || selector.charCodeAt(i) > 127) {
      specificity[2]++
      i = readIdentifier(selector, i)
    }
    else {
      i++
    }
  }
  return specificity
}

function matchesSelector(element: Element, selector: string) {
  const group = /^(.+?):is\((.+) \*\)$/.exec(selector)
  const wrapped = /^:is\((.+)\)$/.exec(selector)
  const query = group ? `${group[2]} ${group[1]}` : wrapped ? wrapped[1]! : selector
  try {
    return element.matches(query)
  }
  catch (error) {
    throw new Error(`The kit CSS resolver cannot match "${selector}"`, { cause: error })
  }
}

function splitKeyword(text: string, keyword: 'and' | 'or'): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') {
      depth++
    }
    else if (text[i] === ')') {
      depth--
    }
    else if (depth === 0 && text.startsWith(` ${keyword} `, i)) {
      parts.push(text.slice(start, i))
      start = i + keyword.length + 2
    }
  }
  return [...parts, text.slice(start)].map(part => part.trim())
}

function supportsHolds(condition: string): boolean {
  const text = condition.trim()
  if (/^not\s/.test(text)) {
    return !supportsHolds(text.slice(3))
  }
  const alternatives = splitKeyword(text, 'or')
  if (alternatives.length > 1) {
    return alternatives.some(supportsHolds)
  }
  const requirements = splitKeyword(text, 'and')
  if (requirements.length > 1) {
    return requirements.every(supportsHolds)
  }
  if (text.startsWith('(') && readUntil(text, 1, ')') === text.length - 1) {
    const inner = text.slice(1, -1).trim()
    return inner.startsWith('(') || /^not\s/.test(inner) ? supportsHolds(inner) : true
  }
  return true
}

function conditionHolds(element: Element, condition: Condition) {
  if (condition.kind === 'media') {
    return !!element.ownerDocument.defaultView?.matchMedia(condition.query).matches
  }
  if (condition.kind === 'supports') {
    return supportsHolds(condition.query)
  }
  return false
}

function matchedSpecificity(element: Element, rule: Rule, selectorFilter: (selector: string) => boolean = () => true): Specificity | undefined {
  if (!rule.conditions.every(condition => conditionHolds(element, condition))) {
    return undefined
  }
  return rule.selectors
    .filter(selector => selectorFilter(selector) && matchesSelector(element, selector))
    .map(specificityOf)
    .sort(compareSpecificity)
    .at(-1)
}

function compareCascade(a: { candidate: Candidate, specificity: Specificity }, b: { candidate: Candidate, specificity: Specificity }) {
  const x = a.candidate
  const y = b.candidate
  if (x.declaration.important !== y.declaration.important) {
    return x.declaration.important ? 1 : -1
  }
  const layer = x.declaration.important ? y.rule.layer - x.rule.layer : x.rule.layer - y.rule.layer
  return (Number.isNaN(layer) ? 0 : layer)
    || compareSpecificity(a.specificity, b.specificity)
    || x.rule.order - y.rule.order
    || x.index - y.index
}

function tokenOf(value: string | undefined) {
  return value === undefined ? undefined : TOKEN.exec(value)?.[1]
}

export function createKitCss(source: string) {
  const rules = parseRules(source)
  const byProperty = new Map<string, Candidate[]>()
  for (const rule of rules) {
    rule.declarations.forEach((declaration, index) => {
      byProperty.set(declaration.property, [...byProperty.get(declaration.property) ?? [], { rule, declaration, index }])
    })
  }

  function declared(element: Element, property: string): string | undefined {
    return (byProperty.get(property) ?? [])
      .map(candidate => ({ candidate, specificity: matchedSpecificity(element, candidate.rule) }))
      .filter((entry): entry is { candidate: Candidate, specificity: Specificity } => !!entry.specificity)
      .sort(compareCascade)
      .at(-1)?.candidate.declaration.value
  }

  function shownColour(element: Element): string | undefined {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const value = declared(node, 'color')
      if (value === undefined || INHERITS.has(value.toLowerCase())) {
        continue
      }
      return tokenOf(value)
    }
    return undefined
  }

  function shownFill(element: Element): string | undefined {
    return tokenOf(declared(element, 'background-color'))
  }

  function openRules(element: Element) {
    if (element.getAttribute('aria-expanded') !== 'true') {
      return []
    }
    return [element, ...element.querySelectorAll('*')]
      .flatMap(node => rules.filter(rule => matchedSpecificity(node, rule, selector => selector.includes('[aria-expanded="true"]'))))
  }

  function drawsOpenState(element: Element) {
    return openRules(element).some(rule => rule.declarations.some(({ property }) => ['color', 'background-color', 'box-shadow'].includes(property)))
  }

  function drawsOpenLine(element: Element) {
    return openRules(element).some(rule => rule.selectors.some(selector => selector.startsWith('.cwa\\:aria-expanded\\:shadow-\\[inset_0_-2px_0_currentColor\\]'))
      && rule.declarations.some(({ property }) => property === 'box-shadow'))
  }

  function trimsToLetters(element: Element) {
    return declared(element, 'text-box') === 'trim-both cap alphabetic'
  }

  function panelInk(panel: Element, theme: KitTheme): PanelInk[] {
    const fill = shownFill(panel)
    if (!fill) {
      throw new Error('The panel has no kit fill')
    }
    const background = resolveKitColour(fill as KitColour, theme)
    const measure = (element: Element, what: string, min: number): PanelInk => {
      const colour = shownColour(element)
      if (!colour) {
        throw new Error(`${what} has no kit colour`)
      }
      return { what, colour, ratio: contrastRatio(resolveKitColour(colour as KitColour, theme), background), min }
    }
    const texts = [panel, ...panel.querySelectorAll('*')]
      .filter(element => !(element instanceof SVGElement) && [...element.childNodes].some(node => node.nodeType === 3 && node.textContent!.trim()))
      .map(element => measure(element, `"${element.textContent!.trim()}"`, 4.5))
    const glyphs = [...panel.querySelectorAll('svg[data-glyph], button svg')]
      .map(svg => measure(svg, svg.getAttribute('data-glyph') ?? `${svg.closest('button')!.getAttribute('aria-label')} glyph`, 3))
    return [...texts, ...glyphs]
  }

  function failingInk(panel: Element): string[] {
    return (['dark', 'light'] as const).flatMap(theme => panelInk(panel, theme)
      .filter(ink => ink.ratio < ink.min)
      .map(ink => `${theme}: ${ink.what} in ${ink.colour} at ${ink.ratio.toFixed(2)}:1`))
  }

  return { shownColour, shownFill, drawsOpenState, drawsOpenLine, trimsToLetters, panelInk, failingInk }
}

export function fillsOnHover(element: Element) {
  return [...element.classList].some(name => /^cwa:hover:bg-/.test(name))
}

export const { shownColour, shownFill, drawsOpenState, drawsOpenLine, trimsToLetters, panelInk, failingInk } = createKitCss(
  readFileSync(resolve(import.meta.dirname, '../../src/runtime/templates/assets/cwa.css'), 'utf8'),
)
