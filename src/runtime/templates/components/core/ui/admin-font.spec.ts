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

describe('the admin\'s own font', () => {
  test('is the system font, which the headings an app styles in its base layer take too', () => {
    expect(compiled).toMatch(/\.cwa\\:admin-font \{ font-family: ui-sans-serif, -apple-system, (?![^;]*system-ui)[^;]*; & :where\(h1, h2, h3, h4, h5, h6\) \{ font-family: inherit; \} \}/)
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
    ['the sign-in pages', join(runtime, 'templates/components/main/auth/_parts/AuthTemplate.vue'), /^<template>\n {2}<div class="cwa:admin-font /m],
  ])('%s use it', (_where, file, root) => {
    expect(readFileSync(file, 'utf8')).toMatch(root)
  })

  test.each(['core/ComponentPlaceholder.vue', 'ui/InlineEdit.vue', 'main/ComponentGroup.vue', 'main/CwaPage.vue'])('%s, inside the app\'s own content, keeps the app\'s font', (file) => {
    expect(readFileSync(join(runtime, 'templates/components', file), 'utf8')).not.toContain('admin-font')
  })
})
