import { describe, expect, test } from 'vitest'
import { templatesToUpdate } from './cwa-templates'

describe('the templates a file change regenerates', () => {
  const cwaRoots = () => ['/site/app/cwa', '/ext']
  const update = (event: string, file: string) => [...templatesToUpdate(event, file, cwaRoots)].sort()

  test('a component folder added or removed renames the components and their admin resources', () => {
    expect(update('add', '/site/app/cwa/components/Hero')).toEqual(['cwa-admin-resources.ts', 'cwa-component-names.ts'])
    expect(update('unlink', '/ext/components')).toEqual(['cwa-admin-resources.ts', 'cwa-component-names.ts'])
  })

  test('a Vue file in a cwa folder regenerates its config, styles, names, admin resources and group declarations', () => {
    expect(update('change', '/site/app/cwa/components/Hero/Hero.vue')).toEqual(['cwa-admin-resources.ts', 'cwa-component-group-declarations.ts', 'cwa-component-names.ts', 'cwa-config.ts', 'cwa-styles.ts'])
  })

  test('a Vue file anywhere else regenerates only the group declarations', () => {
    expect(update('change', '/site/app/components/Card.vue')).toEqual(['cwa-component-group-declarations.ts'])
  })

  test('a changed SVG in a component folder regenerates only the admin resources', () => {
    expect(update('change', '/site/app/cwa/components/Hero/icon.svg')).toEqual(['cwa-admin-resources.ts'])
    expect(update('change', '/site/app/assets/logo.svg')).toEqual([])
  })

  test('a page data config file regenerates the page data template', () => {
    expect(update('change', '/ext/page-data/Article/Article.ts')).toEqual(['cwa-page-data.ts'])
  })

  test('a folder event or a file outside them regenerates nothing', () => {
    expect(update('addDir', '/site/app/cwa/components/Hero')).toEqual([])
    expect(update('change', '/site/app/pages/index.ts')).toEqual([])
  })
})
