// @vitest-environment nuxt
import { describe, test, expect, vi, afterEach } from 'vitest'
import { flushPromises, mount, enableAutoUnmount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import DataTypesPage from './index.vue'

enableAutoUnmount(afterEach)

const { config, lists } = vi.hoisted(() => ({
  config: { BlogArticleData: { name: 'Blog article', pluralName: 'Blog articles' } } as Record<string, { name?: string, pluralName?: string }>,
  lists: { '_cwa-shop-products': { label: 'Products', property: 'variants', columns: [], noun: { singular: 'product', plural: 'products' } } },
}))

vi.mock('#build/cwa-page-data', () => ({ pageDataConfig: config }))
vi.mock('#build/cwa-extension-page-data', () => ({ extensionPageDataTabs: [], extensionPageDataLists: lists }))

const docs = {
  docs: { supportedClass: [{ title: 'BookPageData', supportedProperty: [{ title: 'variants' }] }] },
  pageDataMetadata: { member: ['AbstractPageData', 'BlogArticleData', 'BookPageData', 'ProductPageData'].map(name => ({ resourceClass: `App\\Entity\\${name}` })) },
}

mockNuxtImport('useCwa', () => () => ({
  auth: { user: { '@id': '/_/users/me' } },
  fetchResource: vi.fn(),
  getApiDocumentation: vi.fn(async () => docs),
}))

describe('/_cwa/data', () => {
  test('each type is titled by its plural: the app\'s name, else an extension list\'s noun, else words from its class', async () => {
    mount(DataTypesPage, { attachTo: document.body })
    await flushPromises()

    expect([...document.querySelectorAll('[data-testid="list-row-link"]')].map(link => link.textContent?.trim())).toEqual(['Blog articles', 'Products', 'Product page data'])
  })
})
