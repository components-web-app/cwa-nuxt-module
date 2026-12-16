import { describe, expect, test } from 'vitest'
import { cwaComponentDirs } from './cwa-components'

describe('a cwa folder\'s component directories', () => {
  const ignoreSpecs = ['**/*.spec.{cts,mts,ts}']

  test('registers its components, pages and layouts globally, never a page\'s admin folder or a spec', () => {
    expect(cwaComponentDirs('/site/app/cwa', () => true)).toEqual([
      { path: '/site/app/cwa/components', prefix: 'CwaComponent', global: true, ignore: ignoreSpecs },
      { path: '/site/app/cwa/pages', prefix: 'CwaPage', global: true, ignore: ['**/admin/*', ...ignoreSpecs] },
      { path: '/site/app/cwa/layouts', prefix: 'CwaLayout', global: true, ignore: ignoreSpecs },
    ])
  })

  test('registers only the folders that exist, so Nuxt never warns about a missing one', () => {
    expect(cwaComponentDirs('/ext', dir => dir === '/ext/layouts').map(dir => dir.path)).toEqual(['/ext/layouts'])
  })

  test('takes the priority it is given, but never its ignore list', () => {
    const dirs = cwaComponentDirs('/layer/app/cwa', () => true, { priority: 0.5, ignore: ['nothing'] })

    expect(dirs.map(dir => dir.priority)).toEqual([0.5, 0.5, 0.5])
    expect(dirs[0]!.ignore).toEqual(ignoreSpecs)
  })
})
