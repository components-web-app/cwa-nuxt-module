// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createSSRApp, computed, h, nextTick, ref } from 'vue'
import type { App } from 'vue'
import { renderToString } from 'vue/server-renderer'
import ResourceLoader from './ResourceLoader.vue'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'
import * as cwaComposables from '#cwa/composables/cwa'
import { fakeAdmin } from '../../../../../test/utils/fake-admin'

const styleClasses = vi.hoisted(() => ({ CwaComponentHero: { wide: 'w-full' } }))
vi.mock('#build/cwa-styles', () => ({ styleClasses }))
const warn = vi.hoisted(() => vi.fn())
vi.mock('consola', async importOriginal => ({ ...await importOriginal<typeof import('consola')>(), consola: { warn } }))

const HERO = '/component/heroes/1'
const missingVariant = { '@type': 'Hero', 'uiComponent': 'CwaComponentHeroUiTall', 'uiClassNames': ['style:wide'] }
const missingPage = { '@type': 'Page', 'uiComponent': 'CwaPageLanding' }

describe('ResourceLoader when the app has no component for the resource (#563)', () => {
  let app: App | undefined
  const { admin, events } = fakeAdmin()

  function create(data: Record<string, unknown>, registered: string[], isAdmin: boolean, iri = HERO, componentPrefix = 'CwaComponent') {
    // @ts-expect-error
    vi.spyOn(cwaComposables, 'useCwa').mockImplementation(() => ({
      auth: { user: undefined, signedIn: ref(false), canEdit: computed(() => isAdmin) },
      admin,
      events,
      resources: { getResource: () => ref({ data, apiState: { status: CwaResourceApiStatuses.SUCCESS } }) },
      isStaticRender: false,
    }))
    const created = createSSRApp(ResourceLoader, { iri, componentPrefix })
    for (const name of registered) {
      created.component(name, { name, props: ['iri'], render: () => h('div', name) })
    }
    return created
  }

  async function hydrate(...args: Parameters<typeof create>) {
    const html = await renderToString(create(...args))
    const root = document.createElement('div')
    document.body.append(root)
    root.innerHTML = html
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
    app = create(...args)
    app.mount(root)
    await nextTick()
    expect(errors).not.toHaveBeenCalled()
    expect(warnings).not.toHaveBeenCalled()
    return { html, root }
  }

  afterEach(() => {
    app?.unmount()
    app = undefined
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    warn.mockClear()
  })

  test('a visitor gets the component\'s default UI, with its own styles, for a missing UI variant', async () => {
    const { html, root } = await hydrate(missingVariant, ['CwaComponentHero'], false)

    expect(html).toBe('<div class="w-full">CwaComponentHero</div>')
    expect(root.innerHTML).toBe(html)
  })

  test('an admin gets the same server HTML, and after hydration a warning naming the variant above the default UI', async () => {
    const { html, root } = await hydrate(missingVariant, ['CwaComponentHero'], true)

    expect(html).toBe('<div class="w-full">CwaComponentHero</div>')
    expect(root.querySelector('[role=alert]')!.textContent).toBe(`The component 'CwaComponentHeroUiTall' for resource '${HERO}' cannot be resolved, so visitors see its default UI`)
    expect(root.lastElementChild!.outerHTML).toBe(html)
  })

  test.each([
    ['component', { '@type': 'Hero' }, 'CwaComponentHero', HERO, 'CwaComponent'],
    ['page template', missingPage, 'CwaPageLanding', '/_/pages/1', 'CwaPage'],
  ])('a visitor sees nothing for a missing %s, and an admin a warning naming it after hydration', async (_, data, name, iri, prefix) => {
    const visitor = await hydrate(data, [], false, iri, prefix)
    expect(visitor.html).toBe('<!--v-if-->')
    expect(visitor.root.innerHTML).toBe('<!--v-if-->')
    app!.unmount()

    const admin = await hydrate(data, [], true, iri, prefix)
    expect(admin.html).toBe('<!--v-if-->')
    expect(admin.root.textContent).toBe(`The component '${name}' for resource '${iri}' cannot be resolved, so visitors see nothing here`)
  })

  test('a missing page template never becomes a template that happens to be called Page', async () => {
    expect(await renderToString(create(missingPage, ['CwaPagePage'], false, '/_/pages/1', 'CwaPage'))).toBe('<!--v-if-->')
  })

  test('the warning makes the manager read the component\'s elements again, so an admin can select and delete it', async () => {
    await hydrate({ '@type': 'Hero' }, [], true)

    expect(admin.componentUpdated).toHaveBeenCalledExactlyOnceWith(HERO)
  })

  test('the server logs what is missing, as no visitor is told', async () => {
    await renderToString(create({ '@type': 'Hero' }, [], false))
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('CwaComponentHero'))

    warn.mockClear()
    await renderToString(create({ '@type': 'Hero' }, ['CwaComponentHero'], false))
    expect(warn).not.toHaveBeenCalled()
  })
})
