// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { infoPanel, infoPopover, menuPanel } from './field-looks'

const runtime = fileURLToPath(new URL('../../../../', import.meta.url))
const layer = fileURLToPath(new URL('../../../../../layer/', import.meta.url))
const compiled = readFileSync(join(runtime, 'templates/assets/cwa.css'), 'utf8').replace(/\s+/g, ' ')

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? vueFiles(join(directory, entry.name))
    : entry.name.endsWith('.vue') ? [join(directory, entry.name)] : [])
}

const portalled = /<(PopoverContent|DropdownMenuContent|SelectContent|ComboboxContent|DialogContent|AlertDialogContent)\b[^>]*>/g
const surfaces = vueFiles(runtime).flatMap((file) => {
  const source = readFileSync(file, 'utf8')
  return [...source.matchAll(portalled)].map(([tag, name], index) => ({ surface: `${relative(runtime, file)} ${name} ${index}`, tag }))
})

describe('the admin font a site can set', () => {
  test('is the site\'s own until the site sets --cwa-admin-font, for headings too', () => {
    expect(compiled.match(/\.cwa\\:admin-font\b[^{]*\{[^}]*\}/)?.[0]).toBe('.cwa\\:admin-font), .cwa\\:admin-font :where(h1, h2, h3, h4, h5, h6) { font-family: var(--cwa-admin-font, revert-layer); }')
  })

  test('the module never sets --cwa-admin-font itself', () => {
    expect(/--cwa-admin-font\s*:/.test(compiled)).toBe(false)
  })

  test('menus and information popovers share it', () => {
    for (const look of [menuPanel, infoPanel, infoPopover]) {
      expect(look.split(' ')).toContain('cwa:admin-font')
    }
  })

  test.each(surfaces)('$surface, which opens outside the admin\'s own elements, uses it', ({ tag }) => {
    expect(tag).toMatch(/cwa:admin-font|\b(menuPanel|infoPanel|infoPopover)\b/)
  })

  test.each([
    ['the header', join(runtime, 'templates/components/main/admin/header/Header.vue'), /^<template>\n {2}<div class="cwa:admin-font">/m],
    ['the manager bar', join(runtime, 'templates/components/main/admin/resource-manager/ResourceManager.vue'), /class="cwa:admin-font [^"]*"\n\s+data-testid="manager-bar"/],
    ['the toasts', join(runtime, 'templates/components/core/ui/Toaster.vue'), /aria-label="Notifications"\n\s+tabindex="-1"\n\s+class="cwa:admin-font /],
    ['every /_cwa page', join(layer, 'pages/_cwa/index.vue'), /^<template>\n {2}<div class="cwa:admin-font /m],
    ['the page where an assistant is allowed', join(layer, 'pages/_cwa/connect.vue'), /^<template>\n {2}<main class="cwa:admin-font /m],
  ])('%s use it', (_where, file, root) => {
    expect(readFileSync(file, 'utf8')).toMatch(root)
  })

  test.each(['core/ComponentPlaceholder.vue', 'core/ui/InlineEdit.vue', 'main/ComponentGroup.vue', 'main/CwaPage.vue', 'main/auth/_parts/AuthTemplate.vue'])('%s, which visitors see, keeps the app\'s font', (file) => {
    expect(readFileSync(join(runtime, 'templates/components', file), 'utf8')).not.toContain('admin-font')
  })
})
