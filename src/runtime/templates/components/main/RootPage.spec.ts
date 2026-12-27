// @vitest-environment nuxt
import { nextTick, reactive, ref, toValue } from 'vue'
import type { Ref } from 'vue'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import CwaRootPage from './RootPage.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { useNuxtApp } from '#app/nuxt'

let capturedHeadConfig: { title: () => string | null | undefined } | undefined
let capturedOgImageArgs: any[] = []

const redrawFocus = vi.fn()

// eslint-disable-next-line no-var
var mockElementSize: { width: Ref<number>, height: Ref<number> }
vi.mock('@vueuse/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vueuse/core')>()
  const { ref: vueRef } = await import('vue')
  mockElementSize = { width: vueRef(0), height: vueRef(0) }
  return {
    ...actual,
    useElementSize: () => mockElementSize,
  }
})

mockNuxtImport('useHead', () => (config: any) => {
  capturedHeadConfig = config
})
mockNuxtImport('useError', () => () => ref(null))
const mockRoute = vi.hoisted(() => ({ path: '/', name: undefined as string | undefined, meta: {} }))
mockNuxtImport('useRoute', () => () => mockRoute)
const defineOgImageSpy = vi.hoisted(() => vi.fn())
mockNuxtImport('defineOgImage', () => (...args: any[]) => {
  defineOgImageSpy(...args)
  capturedOgImageArgs = args
})

function mockCwaWithDepths(
  depths: Array<{ dataTitle?: string, dataType?: string, pageTitle?: string, pageReference?: string }>,
  fallbackTitleEnabled = false,
) {
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: {
      depthCount: { value: depths.length },
      pageDataAtDepth: (d: number) => ({
        value: depths[d]?.dataTitle || depths[d]?.dataType
          ? { data: { '@type': depths[d].dataType, 'title': depths[d].dataTitle } }
          : undefined,
      }),
      pageAtDepth: (d: number) => ({
        value: depths[d]?.pageTitle || depths[d]?.pageReference
          ? { data: { title: depths[d].pageTitle, reference: depths[d].pageReference } }
          : undefined,
      }),
    },
    siteConfig: { config: { fallbackTitle: fallbackTitleEnabled } },
    admin: { redrawFocus },
  }))
  mount(CwaRootPage, { shallow: true })
}

function mockCwaWithSiteName(config: { siteName: string }) {
  const siteConfigState = reactive<{ config: Record<string, unknown> }>({
    config: { fallbackTitle: false, ...config },
  })
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    resources: {
      depthCount: { value: 1 },
      pageDataAtDepth: () => ({ value: undefined }),
      pageAtDepth: () => ({ value: undefined }),
    },
    siteConfig: {
      get config() {
        return siteConfigState.config
      },
    },
    admin: { redrawFocus },
  }))
  mount(CwaRootPage, { shallow: true })
  return siteConfigState
}

describe('CWA page', () => {
  beforeEach(() => {
    defineOgImageSpy.mockClear()
    redrawFocus.mockClear()
    mockRoute.path = '/'
    mockRoute.name = undefined
    mockElementSize.width.value = 0
    mockElementSize.height.value = 0
  })

  function createWrapper() {
    vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
      resources: {
        depthCount: { value: 1 },
        pageDataAtDepth: () => ({ value: undefined }),
        pageAtDepth: () => ({ value: undefined }),
      },
      siteConfig: {
        config: {
          fallbackTitle: true,
        },
      },
      admin: { redrawFocus },
    }))

    return mount(CwaRootPage, {
      shallow: true,
    })
  }

  test('should render CwaPage component', () => {
    const wrapper = createWrapper()
    expect(wrapper.findComponent({ name: 'CwaPage' }).exists()).toBe(true)
  })

  test('redraws the admin focus when the page element resizes', async () => {
    createWrapper()
    expect(redrawFocus).not.toHaveBeenCalled()

    mockElementSize.width.value = 800
    await nextTick()
    const afterWidth = redrawFocus.mock.calls.length
    expect(afterWidth).toBeGreaterThan(0)

    mockElementSize.height.value = 600
    await nextTick()
    expect(redrawFocus.mock.calls.length).toBeGreaterThan(afterWidth)
  })

  test('provides cwa-page-depth as 0', () => {
    const wrapper = createWrapper()
    // @ts-expect-error accessing internal provides
    expect(wrapper.vm.$.provides['cwa-page-depth']).toBe(0)
  })

  describe('snapshots', () => {
    test('renders CwaPage inside the page wrapper', () => {
      const wrapper = createWrapper()
      expect(wrapper.element).toMatchSnapshot()
    })
  })

  describe('page title', () => {
    test('returns single title for flat page', () => {
      mockCwaWithDepths([{ dataTitle: 'Events' }])
      expect(capturedHeadConfig!.title()).toBe('Events')
    })

    test('concatenates leaf-first for nested page', () => {
      mockCwaWithDepths([{ dataTitle: 'Conference' }, { dataTitle: 'Programme' }])
      expect(capturedHeadConfig!.title()).toBe('Programme | Conference')
    })

    test('falls back to page.title when no pageData title at that depth', () => {
      mockCwaWithDepths([{ pageTitle: 'Conference' }, { pageTitle: 'Programme' }])
      expect(capturedHeadConfig!.title()).toBe('Programme | Conference')
    })

    test('skips depths with no title', () => {
      mockCwaWithDepths([{ dataTitle: 'Conference' }, {}])
      expect(capturedHeadConfig!.title()).toBe('Conference')
    })

    test('returns fallback value when no titles at any depth and fallback enabled', () => {
      mockCwaWithDepths([{}], true)
      expect(capturedHeadConfig!.title()).toBeNull()
    })

    test('returns null when no titles and fallback disabled', () => {
      mockCwaWithDepths([{}], false)
      expect(capturedHeadConfig!.title()).toBeNull()
    })

    test('skips the API default title at a depth', () => {
      mockCwaWithDepths([{ dataTitle: 'Unnamed Page' }, { dataTitle: 'Who We Are' }])
      expect(capturedHeadConfig!.title()).toBe('Who We Are')
    })

    test('falls back to page.title when page data has the API default title', () => {
      mockCwaWithDepths([{ dataTitle: 'Unnamed Page', pageTitle: 'Events' }])
      expect(capturedHeadConfig!.title()).toBe('Events')
    })

    test('uses the fallback title when every depth has the API default title', () => {
      mockRoute.path = '/about/who-we-are'
      mockCwaWithDepths([{ dataTitle: 'Unnamed Page', pageTitle: 'Unnamed Page' }, { pageTitle: 'Unnamed Page' }], true)
      expect(capturedHeadConfig!.title()).toBe('Who We Are')
    })

    describe('opened by its resource link, whose last path segment is the encoded IRI', () => {
      beforeEach(() => {
        mockRoute.name = '_cwa-resource-page'
        mockRoute.path = '/_cwa/%2F_%2Fpages%2F938525f1-9c65'
      })

      test('is the page\'s reference when it has no title', () => {
        mockCwaWithDepths([{ pageReference: 'about' }], true)
        expect(capturedHeadConfig!.title()).toBe('about')
      })

      test('is the reference of the page opened, the deepest, for a nested page', () => {
        mockCwaWithDepths([{ pageReference: 'Conference' }, { pageReference: 'Programme' }], true)
        expect(capturedHeadConfig!.title()).toBe('Programme')
      })

      test('is the page data\'s class, not its template\'s reference, when the page data has no title', () => {
        mockCwaWithDepths([{ dataType: 'BlogArticleData', pageReference: 'Blog template' }], true)
        expect(capturedHeadConfig!.title()).toBe('Blog Article Data')
      })

      test('is never the encoded IRI when the page has neither', () => {
        mockCwaWithDepths([{}], true)
        expect(capturedHeadConfig!.title()).toBeNull()
      })

      test('is still the page\'s own title when it has one', () => {
        mockCwaWithDepths([{ pageTitle: 'About us', pageReference: 'about' }], true)
        expect(capturedHeadConfig!.title()).toBe('About us')
      })
    })
  })

  describe('og image', () => {
    test('is not defined while the browser hydrates, which a client redirect from a page the server rendered can land in, and is after hydration', () => {
      const nuxtApp = useNuxtApp()
      const hydrating = nuxtApp.isHydrating
      nuxtApp.isHydrating = true
      try {
        mockCwaWithDepths([{ dataTitle: 'Events' }])
        expect(defineOgImageSpy).not.toHaveBeenCalled()
      }
      finally {
        nuxtApp.isHydrating = hydrating
      }

      mockCwaWithDepths([{ dataTitle: 'Events' }])
      expect(defineOgImageSpy).toHaveBeenCalledTimes(1)
    })

    test('calls defineOgImage with CwaDefault component', () => {
      mockCwaWithDepths([{ dataTitle: 'Events' }])
      expect(capturedOgImageArgs[0]).toBe('CwaDefault')
    })

    test('renders the image at 630px high, the height CwaDefault is laid out for', () => {
      mockCwaWithDepths([{ dataTitle: 'Events' }])
      expect(defineOgImageSpy).toHaveBeenCalledWith('CwaDefault', expect.anything(), { height: 630 })
    })

    test('passes pageTitle computed ref as title prop for flat page', () => {
      mockCwaWithDepths([{ dataTitle: 'Events' }])
      expect(capturedOgImageArgs[1].title.value).toBe('Events')
    })

    test('passes leaf-first concatenated title for nested page', () => {
      mockCwaWithDepths([{ dataTitle: 'Conference' }, { dataTitle: 'Programme' }])
      expect(capturedOgImageArgs[1].title.value).toBe('Programme | Conference')
    })

    test('passes the configured site name so the default image does not fall back to cwa.rocks', () => {
      mockCwaWithSiteName({ siteName: 'My Site' })
      expect(defineOgImageSpy).toHaveBeenCalledTimes(1)
      expect(toValue(capturedOgImageArgs[1].siteName)).toBe('My Site')
    })

    test('follows a site name change after mount', () => {
      const siteConfigState = mockCwaWithSiteName({ siteName: 'My Site' })
      siteConfigState.config = { fallbackTitle: false, siteName: 'Renamed Site' }
      expect(defineOgImageSpy).toHaveBeenCalledTimes(1)
      expect(toValue(capturedOgImageArgs[1].siteName)).toBe('Renamed Site')
    })

    test('passes undefined title when no depths have a title', () => {
      mockCwaWithDepths([{}])
      expect(capturedOgImageArgs[1].title.value).toBeUndefined()
    })
  })
})
