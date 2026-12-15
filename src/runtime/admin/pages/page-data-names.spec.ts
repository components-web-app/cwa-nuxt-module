import { afterEach, describe, expect, test, vi } from 'vitest'
import { capitalise, pageDataNames } from './page-data-names'

const mocks = vi.hoisted(() => ({
  config: {} as Record<string, { name?: string, pluralName?: string }>,
  lists: {} as Record<string, { label: string, property: string, columns: [], noun?: { singular: string, plural: string } }>,
}))

vi.mock('#build/cwa-page-data', () => ({ pageDataConfig: mocks.config }))
vi.mock('#build/cwa-extension-page-data', () => ({ extensionPageDataTabs: [], extensionPageDataLists: mocks.lists }))

function docsWith(properties: Record<string, string[]>) {
  return {
    docs: { supportedClass: Object.entries(properties).map(([title, names]) => ({ title, supportedProperty: names.map(name => ({ title: name })) })) },
  } as never
}

const products = { label: 'Products', property: 'variants', columns: [] as [], noun: { singular: 'product', plural: 'products' } }

afterEach(() => {
  for (const key of Object.keys(mocks.config)) delete mocks.config[key]
  for (const key of Object.keys(mocks.lists)) delete mocks.lists[key]
})

describe('pageDataNames', () => {
  test.each([
    ['ProductPageData', 'product page data'],
    ['BlogArticleData', 'blog article data'],
    ['App\\Entity\\BlogArticleData', 'blog article data'],
    ['HTMLPageData', 'html page data'],
    ['FAQData', 'faq data'],
    ['Event', 'event'],
    [undefined, 'page data'],
    ['', 'page data'],
  ])('with no name set, %s is "%s", singular and plural alike, as data is uncountable', (type, words) => {
    expect(pageDataNames(type)).toEqual({ singular: words, plural: words })
  })

  test('the app\'s name and plural name win over an extension list\'s noun', () => {
    mocks.config.ProductPageData = { name: 'item', pluralName: 'items' }
    mocks.lists['_cwa-shop-products'] = products

    expect(pageDataNames('ProductPageData', docsWith({ ProductPageData: ['variants'] }))).toEqual({ singular: 'item', plural: 'items' })
  })

  test('an app\'s name with no plural name is the plural unchanged, never a guessed plural', () => {
    mocks.config.ProductPageData = { name: 'stock' }
    mocks.lists['_cwa-shop-products'] = products

    expect(pageDataNames('ProductPageData', docsWith({ ProductPageData: ['variants'] }))).toEqual({ singular: 'stock', plural: 'stock' })
  })

  test('an app\'s plural name alone leaves the singular to the extension\'s noun', () => {
    mocks.config.ProductPageData = { pluralName: 'goods' }
    mocks.lists['_cwa-shop-products'] = products

    expect(pageDataNames('ProductPageData', docsWith({ ProductPageData: ['variants'] }))).toEqual({ singular: 'product', plural: 'goods' })
  })

  test('with no name from the app, a type with an extension list\'s property takes that list\'s noun', () => {
    mocks.lists['_cwa-shop-products'] = products

    expect(pageDataNames('App\\Entity\\BookPageData', docsWith({ BookPageData: ['title', 'variants'] }))).toEqual({ singular: 'product', plural: 'products' })
  })

  test('a list\'s noun is never used for a type its API docs do not give the list\'s property, or before the docs are known', () => {
    mocks.lists['_cwa-shop-products'] = products

    expect(pageDataNames('BlogArticleData', docsWith({ BlogArticleData: ['title'] }))).toEqual({ singular: 'blog article data', plural: 'blog article data' })
    expect(pageDataNames('BookPageData')).toEqual({ singular: 'book page data', plural: 'book page data' })
  })

  test('a list without a noun is passed over for the next list that has one', () => {
    mocks.lists['_cwa-shop-stock'] = { label: 'Stock', property: 'variants', columns: [] }
    mocks.lists['_cwa-shop-products'] = products

    expect(pageDataNames('BookPageData', docsWith({ BookPageData: ['variants'] }))).toEqual({ singular: 'product', plural: 'products' })
  })

  test('names written in sentence case read mid-sentence, while an acronym keeps its capitals', () => {
    mocks.config.BlogArticleData = { name: 'Blog article', pluralName: 'Blog articles' }
    mocks.config.FaqData = { name: 'FAQ', pluralName: 'FAQs' }
    mocks.lists['_cwa-shop-products'] = { ...products, noun: { singular: 'Product', plural: 'Products' } }

    expect(pageDataNames('BlogArticleData')).toEqual({ singular: 'blog article', plural: 'blog articles' })
    expect(pageDataNames('FaqData')).toEqual({ singular: 'FAQ', plural: 'FAQs' })
    expect(pageDataNames('BookPageData', docsWith({ BookPageData: ['variants'] }))).toEqual({ singular: 'product', plural: 'products' })
  })

  test('an empty name from the app counts as not set', () => {
    mocks.config.BlogArticleData = { name: '', pluralName: '' }

    expect(pageDataNames('BlogArticleData')).toEqual({ singular: 'blog article data', plural: 'blog article data' })
  })
})

describe('capitalise', () => {
  test('capitalises only the first letter, for where a title starts', () => {
    expect(capitalise('blog article data')).toBe('Blog article data')
    expect(capitalise('FAQs')).toBe('FAQs')
  })
})
