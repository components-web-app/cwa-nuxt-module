// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createRouter, createWebHistory } from 'vue-router'
import type { Router } from 'vue-router'
import ResourceModalOverlay from './ResourceModalOverlay.vue'
import ResourceModalOverlayTemplate from './ResourceModalOverlayTemplate.vue'

const current = vi.hoisted(() => ({ router: undefined as Router | undefined }))

vi.mock('vue-router', async (importOriginal) => {
  const mod = await importOriginal<typeof import('vue-router')>()
  return { ...mod, useRoute: () => current.router!.currentRoute.value, useRouter: () => current.router }
})

enableAutoUnmount(afterEach)

const NuxtPage = { name: 'NuxtPage', emits: ['close', 'reload'], template: '<div data-testid="child-page" />' }
const component = { template: '<div />' }
const item = '/_cwa/routes/uuid?page=2'
const list = '/_cwa/routes?page=2'

async function mountOverlay(visited: string[], props: Record<string, unknown> = { overlay: false }) {
  window.history.replaceState(null, '', '/')
  const router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/_cwa', component },
      { path: '/_cwa/routes', name: '_cwa-routes', component },
      { path: '/_cwa/routes/:iri', name: '_cwa-routes-iri', component },
      { path: '/_cwa/sku', name: '_cwa-shop-sku-iris', component },
      { path: '/_cwa/sku/:iri', name: '_cwa-shop-sku-iris-iri', component },
    ],
  })
  current.router = router
  for (const path of visited) {
    await router.push(path)
  }
  const back = vi.spyOn(router, 'back').mockImplementation(() => undefined)
  const wrapper = mount(ResourceModalOverlay, { props, global: { stubs: { NuxtPage } } })
  return { router, back, wrapper, page: wrapper.findComponent({ name: 'NuxtPage' }) }
}

describe('ResourceModalOverlay', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  test('wraps the item page in the overlay by default', async () => {
    const { wrapper } = await mountOverlay([list, item], {})

    expect(wrapper.findComponent(ResourceModalOverlayTemplate).props('show')).toBe(true)
    expect(wrapper.findComponent(ResourceModalOverlayTemplate).find('[data-testid="child-page"]').exists()).toBe(true)
  })

  test('without the overlay, an item page that portals its own dialog renders bare and passes its reload on', async () => {
    const { wrapper, page } = await mountOverlay([list, item])

    expect(wrapper.findComponent(ResourceModalOverlayTemplate).exists()).toBe(false)
    expect(page.exists()).toBe(true)
    page.vm.$emit('reload')
    expect(wrapper.emitted('reload')).toHaveLength(1)
  })

  test('an item opened from its list closes by going back to it, so Back never opens it again (#528)', async () => {
    const { router, back, page } = await mountOverlay(['/_cwa', list, item])

    page.vm.$emit('close')
    await flushPromises()

    expect(back).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.fullPath).toBe(item)
  })

  test.each([
    ['another page', ['/_cwa', item]],
    ['its own address', [item]],
    ['another item', [list, '/_cwa/routes/other', item]],
  ])('an item opened from %s closes by putting its list in its place (#528)', async (_, visited) => {
    const { router, back, page } = await mountOverlay(visited)
    const { position } = window.history.state

    page.vm.$emit('close')
    await flushPromises()

    expect(back).not.toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe(list)
    expect(window.history.state.position).toBe(position)
  })

  test('closes to the list whose name the item route ends with, even when the list\'s own name holds -iri, as an extension\'s may', async () => {
    const { router, page } = await mountOverlay(['/_cwa/sku/uuid?page=2'])

    page.vm.$emit('close')
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/_cwa/sku?page=2')
  })
})
