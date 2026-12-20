// The kit's colour tokens, dark and light, and the colour pairs whose contrast the specs check.
import { badgeLookColours, badgeTintPercent, buttonLookColours, pressedLookColours, statLookColours } from '../runtime/templates/components/core/ui/kit-looks'
import type { BadgeTone, ButtonTone, ButtonVariant, KitLookColour, StatTone } from '../runtime/templates/components/core/ui/kit-looks'

export type KitTheme = 'dark' | 'light'

export type KitTokenValue = string | { mix: string, percent: number }

export const kitColourTokens = [
  { name: 'surface', use: 'Bar, modal and page', dark: '#1c1917', light: '#ffffff' },
  { name: 'surface-hover', use: 'Table or list row on hover', dark: '#141210', light: '#fafaf9' },
  { name: 'surface-raised', use: 'Admin page, modal footer', dark: '#292524', light: '#f5f5f4' },
  { name: 'surface-menu', use: 'Menu, popover and toast', dark: '#292524', light: '#ffffff' },
  { name: 'surface-info', use: 'Information popover, dark in both themes, with white text', dark: '#0c0a09', light: '#1c1917' },
  { name: 'accent-on-info', use: 'An information popover\'s ⓘ and title, and a scheduled status glyph on it', dark: '#60a5fa', light: '#60a5fa' },
  { name: 'muted-on-info', use: 'Secondary text or a muted status glyph on an information popover', dark: '#a8a29e', light: '#a8a29e' },
  { name: 'warning-on-info', use: 'A draft status glyph on an information popover', dark: '#ffaa00', light: '#ffaa00' },
  { name: 'success-on-info', use: 'A live or saved status glyph on an information popover', dark: '#9cdd05', light: '#9cdd05' },
  { name: 'button', use: 'Soft button fill', dark: '#44403c', light: '#e7e5e4' },
  { name: 'shimmer', use: 'The band sweeping across skeletons', dark: 'rgb(255 255 255 / 0.24)', light: 'rgb(255 255 255 / 0.9)' },
  { name: 'menu-highlight', use: 'Highlighted menu option', dark: '#57534e', light: '#e7e5e4' },
  { name: 'field', use: 'Every input\'s fill', dark: '#383430', light: '#d6d3d1' },
  { name: 'field-hover', use: 'Field hover, soft button hover', dark: '#2f2b28', light: '#c9c4c0' },
  { name: 'chip', use: 'Chips inside a field', dark: '#6e6964', light: '#b8b2ad' },
  { name: 'field-danger', use: 'Field in error, soft danger button hover', dark: '#6f514c', light: '#dabfbd' },
  { name: 'field-warning', use: 'Field in conflict', dark: '#6d5e45', light: '#dcc9ad' },
  { name: 'muted-on-field', use: 'Placeholders and muted text on a fill', dark: '#a8a29e', light: '#4f4a45' },
  { name: 'fg-disabled', use: 'A disabled field\'s value and placeholder', dark: '#8a847f', light: '#78716c' },
  { name: 'tree-line', use: 'Tree connector lines', dark: '#78716c', light: '#8a837e' },
  { name: 'toggle-off', use: 'Toggle track when off', dark: '#78716c', light: '#78716c' },
  { name: 'step-hover', use: 'Hover on a control nested in a field', dark: 'rgb(255 255 255 / 0.17)', light: 'rgb(28 25 23 / 0.16)' },
  { name: 'step-press', use: 'A nested control while pressed', dark: 'rgb(255 255 255 / 0.3)', light: 'rgb(28 25 23 / 0.3)' },
  { name: 'type-static', use: 'Static page type', dark: '#60a5fa', light: '#2563eb' },
  { name: 'type-dynamic', use: 'Dynamic page type', dark: '#facc15', light: '#a16207' },
  { name: 'line', use: 'Dividers only', dark: '#44403c', light: '#d6d3d1' },
  { name: 'fg', use: 'Text and values', dark: '#f5f5f4', light: '#1c1917' },
  { name: 'fg-secondary', use: 'Section headings in modals and admin pages', dark: '#d6d3d1', light: '#57534e' },
  { name: 'fg-muted', use: 'Labels in the bar, helper text', dark: '#a8a29e', light: '#57534e' },
  { name: 'accent', use: 'Primary button fill, selected tab, toggle on', dark: '#2563eb', light: '#2563eb' },
  { name: 'accent-hover', use: 'Primary button hover', dark: '#1d4ed8', light: '#1d4ed8' },
  { name: 'accent-open', use: 'Primary button while its menu is open', dark: '#1e40af', light: '#1e40af' },
  { name: 'accent-fg', use: 'Focus ring, links, accent text', dark: '#60a5fa', light: '#1d4ed8' },
  { name: 'accent-tint', use: 'Accent badge fill', dark: { mix: 'accent', percent: 28 }, light: { mix: 'accent', percent: 12 } },
  { name: 'success', use: 'Saved glyph', dark: '#9cdd05', light: '#3f6212' },
  { name: 'line-saving', use: 'Bar status line while saving', dark: '#93c5fd', light: '#1d4ed8' },
  { name: 'line-saved', use: 'Bar status line once saved', dark: '#9cdd05', light: '#3f6212' },
  { name: 'line-danger', use: 'Bar status line, error', dark: '#fecaca', light: '#991b1b' },
  { name: 'line-warning', use: 'Bar status line, conflict', dark: '#fcd34d', light: '#92400e' },
  { name: 'warning', use: 'Draft, conflict and long-wait glyph', dark: '#ffaa00', light: '#b45309' },
  { name: 'danger', use: 'Error glyph', dark: '#fca5a5', light: '#b91c1c' },
  { name: 'danger-fill', use: 'Destructive button fill', dark: '#dc2626', light: '#dc2626' },
  { name: 'danger-fill-hover', use: 'Destructive button hover', dark: '#b91c1c', light: '#b91c1c' },
  { name: 'danger-fill-open', use: 'Destructive button while its menu is open', dark: '#991b1b', light: '#991b1b' },
  { name: 'danger-fg', use: 'Error text', dark: '#fca5a5', light: '#b91c1c' },
  { name: 'danger-on-highlight', use: 'A danger menu item while highlighted', dark: '#fecaca', light: '#b91c1c' },
  { name: 'highlight', use: 'Reorder, clone and selection', dark: '#e30a6c', light: '#e30a6c' },
] as const satisfies readonly { name: string, use: string, dark: KitTokenValue, light: KitTokenValue }[]

export type KitColourToken = typeof kitColourTokens[number]['name']

export type KitColour = KitColourToken | 'white' | 'transparent' | { tint: KitColourToken, percent: number }

export interface KitContrastPair {
  fg: KitColour
  bg: KitColour
  min: 3 | 4.5
  use: string
}

const tokenValues = new Map<string, Record<KitTheme, KitTokenValue>>(kitColourTokens.map(token => [token.name, token]))

function isToken(name: string): name is KitColourToken {
  return tokenValues.has(name)
}

function asKitColour(colour: KitLookColour): KitColour {
  if (typeof colour === 'object') {
    if (!isToken(colour.tint)) {
      throw new Error(`"${colour.tint}" is not a kit colour token`)
    }
    return { tint: colour.tint, percent: badgeTintPercent }
  }
  if (colour === 'white' || colour === 'transparent' || isToken(colour)) {
    return colour
  }
  throw new Error(`"${colour}" is not a kit colour token`)
}

function capitalise(word: string): string {
  return `${word[0]!.toUpperCase()}${word.slice(1)}`
}

const buttonVariants: ButtonVariant[] = ['solid', 'soft', 'ghost']
const buttonTones: ButtonTone[] = ['accent', 'danger']
const badgeTones: BadgeTone[] = ['neutral', 'accent', 'success', 'warning', 'danger']

function buttonPairs(): KitContrastPair[] {
  return buttonVariants.flatMap(variant => buttonTones.flatMap((tone) => {
    const { rest, hover, open } = buttonLookColours(variant, tone)
    return [
      { fg: asKitColour(rest.fg), bg: asKitColour(rest.bg), min: 4.5 as const, use: `${capitalise(variant)} ${tone} button` },
      { fg: asKitColour(hover.fg), bg: asKitColour(hover.bg), min: 4.5 as const, use: `${capitalise(variant)} ${tone} button on hover` },
      { fg: asKitColour(open.fg), bg: asKitColour(open.bg), min: 4.5 as const, use: `${capitalise(variant)} ${tone} button while its menu is open` },
    ]
  }))
}

function pressedPairs(): KitContrastPair[] {
  const { text, fill, hover } = pressedLookColours()
  return [
    { fg: asKitColour(text), bg: asKitColour(fill), min: 4.5, use: 'A toggle button that is on' },
    { fg: asKitColour(text), bg: asKitColour(hover), min: 4.5, use: 'A toggle button that is on, on hover' },
    ...([fill, hover].flatMap(box => (['surface', 'button'] as const).map(bg => ({ fg: asKitColour(box), bg, min: 3 as const, use: `The box of a toggle button that is on, beside ${bg === 'button' ? 'one that is off' : 'the bar'}` })))),
  ]
}

function badgePairs(): KitContrastPair[] {
  return badgeTones.flatMap((tone) => {
    const { text, fill, mark } = badgeLookColours(tone)
    return [
      { fg: asKitColour(text), bg: asKitColour(fill), min: 4.5 as const, use: `${capitalise(tone)} badge` },
      { fg: asKitColour(mark), bg: asKitColour(fill), min: 3 as const, use: `${capitalise(tone)} badge dot` },
    ]
  })
}

function statPairs(): KitContrastPair[] {
  const { tile, label, value, caption, tones } = statLookColours()
  const toneNames = Object.keys(tones) as StatTone[]
  return [
    { fg: asKitColour(label), bg: asKitColour(tile), min: 4.5 as const, use: 'Stat tile label' },
    { fg: asKitColour(value), bg: asKitColour(tile), min: 4.5 as const, use: 'Stat tile value' },
    { fg: asKitColour(caption), bg: asKitColour(tile), min: 4.5 as const, use: 'Stat tile caption' },
    ...toneNames.flatMap(tone => [
      { fg: asKitColour(tones[tone]), bg: asKitColour(tile), min: 4.5 as const, use: `Stat tile ${tone} change and its arrow` },
    ]),
  ]
}

export const kitContrastPairs: KitContrastPair[] = [
  { fg: 'fg', bg: 'surface', min: 4.5, use: 'Text' },
  { fg: 'fg-muted', bg: 'surface-hover', min: 4.5, use: 'Secondary text in a hovered row' },
  { fg: 'fg-secondary', bg: 'surface-hover', min: 4.5, use: 'Text of an open log line' },
  { fg: 'danger-fg', bg: 'surface-hover', min: 4.5, use: 'Failed log line while hovered or open' },
  { fg: 'accent-fg', bg: 'surface-raised', min: 4.5, use: 'Show all under a list of filters' },
  { fg: 'white', bg: 'accent', min: 4.5, use: 'A chosen filter value' },
  { fg: 'white', bg: 'accent-hover', min: 4.5, use: 'A chosen filter value, hovered' },
  { fg: 'accent-fg', bg: 'surface-hover', min: 4.5, use: 'Link in a hovered row' },
  { fg: 'fg', bg: 'surface-raised', min: 4.5, use: 'Text on a modal footer' },
  { fg: 'fg', bg: 'surface-menu', min: 4.5, use: 'Text in a menu' },
  { fg: 'white', bg: 'surface-info', min: 4.5, use: 'Information popover text and its Close' },
  { fg: 'accent-on-info', bg: 'surface-info', min: 4.5, use: 'Information popover ⓘ, title and links' },
  { fg: 'muted-on-info', bg: 'surface-info', min: 4.5, use: 'Secondary text, or a new or group glyph, on an information popover' },
  { fg: 'warning-on-info', bg: 'surface-info', min: 3, use: 'Draft glyph on an information popover' },
  { fg: 'success-on-info', bg: 'surface-info', min: 3, use: 'Live or saved glyph on an information popover' },
  { fg: 'fg', bg: 'menu-highlight', min: 4.5, use: 'Highlighted option' },
  { fg: 'fg-secondary', bg: 'menu-highlight', min: 4.5, use: 'A highlighted option\'s description or reason, and a highlighted None' },
  { fg: 'danger-on-highlight', bg: 'menu-highlight', min: 4.5, use: 'A highlighted danger menu item' },
  { fg: 'fg-muted', bg: 'surface-menu', min: 4.5, use: 'An option\'s description, None, and calendar days outside the month and weekday names' },
  { fg: 'danger-fg', bg: 'surface-menu', min: 4.5, use: 'A danger menu item' },
  { fg: 'fg-secondary', bg: 'surface-menu', min: 4.5, use: 'Calendar navigation buttons' },
  { fg: 'surface', bg: 'fg', min: 4.5, use: 'The selected calendar day' },
  { fg: 'fg', bg: 'field', min: 4.5, use: 'Field value, neutral badge' },
  { fg: 'fg', bg: 'field-hover', min: 4.5, use: 'Field value on hover' },
  { fg: 'fg', bg: 'step-hover', min: 3, use: 'A nested control\'s glyph, hovered' },
  { fg: 'muted-on-field', bg: 'field', min: 4.5, use: 'Placeholder' },
  { fg: 'muted-on-field', bg: 'field-hover', min: 4.5, use: 'Placeholder on hover' },
  { fg: 'fg-secondary', bg: 'button', min: 4.5, use: 'Dashboard card icon and description on hover' },
  { fg: 'fg-disabled', bg: 'field', min: 3, use: 'Disabled value and placeholder' },
  { fg: 'fg-secondary', bg: 'surface', min: 4.5, use: 'Section heading' },
  { fg: 'fg-muted', bg: 'surface', min: 4.5, use: 'Bar label, helper text, secondary link' },
  { fg: 'accent-fg', bg: 'surface', min: 4.5, use: 'Link, focus ring' },
  { fg: 'danger-fg', bg: 'surface', min: 4.5, use: 'Error text' },
  { fg: 'fg', bg: 'accent-tint', min: 4.5, use: 'Found text in a searched list' },
  { fg: 'success', bg: 'field', min: 3, use: 'Saved glyph' },
  { fg: 'fg-muted', bg: 'field', min: 3, use: 'Empty file thumbnail mark' },
  { fg: 'line-saving', bg: 'field', min: 3, use: 'Saving line' },
  { fg: 'line-saving', bg: 'field-hover', min: 3, use: 'Saving line on hover' },
  { fg: 'line-saved', bg: 'field', min: 3, use: 'Saved line' },
  { fg: 'line-saved', bg: 'field-hover', min: 3, use: 'Saved line on hover' },
  { fg: 'line-danger', bg: 'field-danger', min: 3, use: 'Error line' },
  { fg: 'line-warning', bg: 'field-warning', min: 3, use: 'Conflict line' },
  { fg: 'danger', bg: 'field-danger', min: 3, use: 'Error glyph' },
  { fg: 'warning', bg: 'field-warning', min: 3, use: 'Conflict glyph' },
  { fg: 'type-static', bg: 'surface', min: 3, use: 'Static page marker' },
  { fg: 'type-dynamic', bg: 'surface', min: 3, use: 'Dynamic page marker' },
  { fg: 'success', bg: 'surface', min: 3, use: 'Reachable page data, dialog edge' },
  { fg: 'warning', bg: 'surface', min: 3, use: 'Draft glyph; unreachable page data, dialog edge' },
  { fg: 'surface', bg: 'warning', min: 4.5, use: 'Unpublished count beside Edit and Done' },
  { fg: 'fg', bg: { tint: 'type-static', percent: 15 }, min: 4.5, use: 'Text on the top bar tinted while editing a page' },
  { fg: 'fg-muted', bg: { tint: 'type-static', percent: 15 }, min: 4.5, use: 'Muted text on the top bar tinted while editing a page' },
  { fg: 'success', bg: { tint: 'type-static', percent: 15 }, min: 3, use: 'The saved tick on the top bar tinted while editing a page' },
  { fg: 'warning', bg: { tint: 'type-static', percent: 15 }, min: 3, use: 'The unpublished count on the top bar tinted while editing a page' },
  { fg: 'fg', bg: { tint: 'type-dynamic', percent: 15 }, min: 4.5, use: 'Text on the top bar tinted while editing a template' },
  { fg: 'fg-muted', bg: { tint: 'type-dynamic', percent: 15 }, min: 4.5, use: 'Muted text on the top bar tinted while editing a template' },
  { fg: 'success', bg: { tint: 'type-dynamic', percent: 15 }, min: 3, use: 'The saved tick on the top bar tinted while editing a template' },
  { fg: 'warning', bg: { tint: 'type-dynamic', percent: 15 }, min: 3, use: 'The unpublished count on the top bar tinted while editing a template' },
  { fg: 'fg', bg: { tint: 'success', percent: 15 }, min: 4.5, use: 'Text on the top bar tinted while editing routed page data' },
  { fg: 'fg-muted', bg: { tint: 'success', percent: 15 }, min: 4.5, use: 'Muted text on the top bar tinted while editing routed page data' },
  { fg: 'success', bg: { tint: 'success', percent: 15 }, min: 3, use: 'The saved tick on the top bar tinted while editing routed page data' },
  { fg: 'warning', bg: { tint: 'success', percent: 15 }, min: 3, use: 'The unpublished count on the top bar tinted while editing routed page data' },
  { fg: 'fg', bg: { tint: 'warning', percent: 15 }, min: 4.5, use: 'Text on the top bar tinted while editing unrouted page data' },
  { fg: 'fg-muted', bg: { tint: 'warning', percent: 15 }, min: 4.5, use: 'Muted text on the top bar tinted while editing unrouted page data' },
  { fg: 'success', bg: { tint: 'warning', percent: 15 }, min: 3, use: 'The saved tick on the top bar tinted while editing unrouted page data' },
  { fg: 'warning', bg: { tint: 'warning', percent: 15 }, min: 3, use: 'The unpublished count on the top bar tinted while editing unrouted page data' },
  { fg: 'toggle-off', bg: 'surface', min: 3, use: 'Toggle track, off' },
  { fg: 'tree-line', bg: 'surface', min: 3, use: 'Tree line' },
  { fg: 'accent-fg', bg: 'surface-menu', min: 3, use: 'Selected level\'s border in the resource stack' },
  { fg: 'accent-fg', bg: 'surface', min: 3, use: 'An icon-only trigger\'s glyph while its popover is open' },
  { fg: 'accent-fg', bg: 'surface-menu', min: 3, use: 'An icon-only trigger\'s glyph in a menu or popover while its popover is open' },
  { fg: 'accent-fg', bg: 'menu-highlight', min: 3, use: 'A menu ⓘ\'s glyph while its reasons are open and it is highlighted' },
  { fg: 'accent-fg', bg: 'field', min: 3, use: 'A glyph in a field while its popover is open (the date picker\'s calendar button)' },
  { fg: 'fg-muted', bg: 'accent-tint', min: 4.5, use: 'Presence "+N elsewhere" while its list is open' },
  { fg: 'fg-secondary', bg: 'surface-raised', min: 4.5, use: 'A choice card\'s icon and line' },
  { fg: 'fg-secondary', bg: 'accent-tint', min: 4.5, use: 'A chosen card\'s icon and line' },
  { fg: 'fg', bg: 'button', min: 4.5, use: 'A choice card\'s title on hover' },
  { fg: 'fg-muted', bg: 'surface-raised', min: 3, use: 'A choice card\'s empty radio' },
  { fg: 'fg-muted', bg: 'button', min: 3, use: 'A choice card\'s empty radio on hover' },
  { fg: 'accent-fg', bg: 'accent-tint', min: 3, use: 'A chosen card\'s border and radio' },
  { fg: 'fg', bg: { tint: 'accent-fg', percent: 10 }, min: 4.5, use: 'Info alert title and route recommendation' },
  { fg: 'fg-secondary', bg: { tint: 'accent-fg', percent: 10 }, min: 4.5, use: 'Info alert text' },
  { fg: 'fg-muted', bg: { tint: 'accent-fg', percent: 10 }, min: 4.5, use: 'Route recommendation\'s source line' },
  { fg: 'accent-fg', bg: { tint: 'accent-fg', percent: 10 }, min: 3, use: 'Info alert glyph' },
  { fg: 'fg', bg: { tint: 'warning', percent: 10 }, min: 4.5, use: 'Warning alert title and the Dashboard\'s Needs attention links' },
  { fg: 'fg-secondary', bg: { tint: 'warning', percent: 10 }, min: 4.5, use: 'Warning alert text' },
  { fg: 'warning', bg: { tint: 'warning', percent: 10 }, min: 3, use: 'Warning alert glyph' },
  ...buttonPairs(),
  ...pressedPairs(),
  ...badgePairs(),
  ...statPairs(),
  { fg: 'fg', bg: 'button', min: 4.5, use: 'Table header' },
  { fg: 'accent-fg', bg: 'button', min: 3, use: 'Sorted column\'s arrow and line' },
  { fg: 'fg-muted', bg: 'button', min: 3, use: 'Sortable column\'s arrows' },
  { fg: 'fg-muted', bg: 'surface-raised', min: 4.5, use: 'Section description, unselected page section' },
  { fg: 'fg', bg: 'field', min: 4.5, use: 'Selected page section and its edge' },
]

export function kitTokenCss(value: KitTokenValue): string {
  return typeof value === 'string' ? value : `color-mix(in srgb, var(--cwa-color-${value.mix}) ${value.percent}%, var(--cwa-color-surface))`
}

export function kitThemeStyle(theme: KitTheme): Record<string, string> {
  return Object.fromEntries(kitColourTokens.map(token => [`--cwa-color-${token.name}`, kitTokenCss(token[theme])]))
}

export function kitTokenValue(token: KitColourToken, theme: KitTheme): KitTokenValue {
  return tokenValues.get(token)![theme]
}

export type Rgba = [number, number, number, number]

export function parseColour(value: string): Rgba {
  const colour = value.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour)
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map(d => d + d).join('') : hex[1]!
    return [0, 2, 4].map(i => Number.parseInt(digits.slice(i, i + 2), 16)).concat(1) as Rgba
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)$/i.exec(colour)
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number.parseFloat(rgb[4]) / 100 : Number.parseFloat(rgb[4])
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha]
  }
  throw new Error(`Unsupported colour "${value}"`)
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3]
  return [0, 1, 2].map(i => top[i]! * a + bottom[i]! * (1 - a)).concat(1) as Rgba
}

function luminance([r, g, b]: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!
}

export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const front = fg[3] < 1 ? over(fg, bg) : fg
  const [high, low] = [luminance(front), luminance(bg)].sort((a, b) => b - a)
  return (high! + 0.05) / (low! + 0.05)
}

function mix(top: Rgba, bottom: Rgba, percent: number): Rgba {
  const amount = percent / 100
  return [0, 1, 2].map(i => top[i]! * amount + bottom[i]! * (1 - amount)).concat(1) as Rgba
}

export function resolveKitColour(colour: KitColour, theme: KitTheme): Rgba {
  if (colour === 'white') {
    return [255, 255, 255, 1]
  }
  const surface = parseColour(kitTokenValue('surface', theme) as string)
  if (colour === 'transparent') {
    return surface
  }
  if (typeof colour === 'object') {
    return mix(resolveKitColour(colour.tint, theme), surface, colour.percent)
  }
  const value = kitTokenValue(colour, theme)
  if (typeof value === 'object') {
    return mix(resolveKitColour(value.mix as KitColourToken, theme), surface, value.percent)
  }
  const parsed = parseColour(value)
  return parsed[3] < 1 ? over(parsed, surface) : parsed
}

export function measureKitPair(pair: KitContrastPair, theme: KitTheme): number {
  return contrastRatio(resolveKitColour(pair.fg, theme), resolveKitColour(pair.bg, theme))
}

export function kitColourLabel(colour: KitColour): string {
  if (colour === 'transparent') {
    return 'surface (transparent)'
  }
  return typeof colour === 'object' ? `${colour.tint} at ${colour.percent}%` : colour
}
