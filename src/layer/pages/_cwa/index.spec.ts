// @vitest-environment nuxt
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import AdminWrapper from './index.vue'

const { mockUseHead } = vi.hoisted(() => ({ mockUseHead: vi.fn() }))

mockNuxtImport('useHead', () => mockUseHead)

enableAutoUnmount(afterEach)

function mountWrapper() {
  return mount(AdminWrapper, {
    global: {
      stubs: {
        NuxtPage: { template: '<div data-testid="admin-page" />' },
        BottomBar: { template: '<nav data-testid="admin-bottom-bar" />' },
        CwaLogo: true,
      },
    },
  })
}

describe('the /_cwa wrapper (#518)', () => {
  test('mounts the phone bottom bar around every admin page', () => {
    const wrapper = mountWrapper()

    expect(wrapper.find('[data-testid="admin-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="admin-bottom-bar"]').exists()).toBe(true)
  })

  test('below sm, leaves room at the bottom for the bar and the home indicator, so no content hides behind it', () => {
    const wrapper = mountWrapper()

    expect(wrapper.classes()).toContain('cwa:max-sm:pb-[calc(3.5rem+1px+env(safe-area-inset-bottom))]')
  })

  test('puts the admin page alone in the one main landmark, the skip link\'s target, leaving the logo and the bottom bar outside it', () => {
    const wrapper = mountWrapper()

    const main = wrapper.findAll('main')
    expect(main).toHaveLength(1)
    expect(main[0]!.attributes('id')).toBe('cwa-admin-main')
    expect(main[0]!.attributes('tabindex')).toBe('-1')
    expect(main[0]!.find('[data-testid="admin-page"]').exists()).toBe(true)
    expect(main[0]!.find('[data-testid="admin-bottom-bar"]').exists()).toBe(false)
    expect(main[0]!.find('a[href="https://cwa.rocks"]').exists()).toBe(false)
  })

  test('below sm, pads the page\'s scrolling for the bottom bar, so a focused control is never scrolled under it, and leaves the top to the header, which pads for its own height (#657)', () => {
    mountWrapper()

    expect(mockUseHead).toHaveBeenCalledWith(expect.objectContaining({
      htmlAttrs: { class: 'cwa:max-sm:scroll-pb-[calc(3.5rem+1px+env(safe-area-inset-bottom))]' },
    }))
  })
})
