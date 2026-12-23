// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, nextTick, reactive, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Router } from 'vue-router'
import PeerOutlines from './PeerOutlines.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { Presence, presenceColour, SELF_COLOUR } from '#cwa/admin/realtime/presence'
import { registerInstance, unregisterInstance } from '#cwa/admin/editing/manageable-instances'
import { ResourcesStore } from '#cwa/storage/stores/resources/resources-store'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'
import { elementAt } from '../../../../../../../../test/utils/element-at'

const appContainer = vi.hoisted(() => ({ element: undefined as HTMLElement | undefined }))

vi.mock('#app/nuxt', async importOriginal => ({
  ...await importOriginal<typeof import('#app/nuxt')>(),
  useNuxtApp: () => ({ vueApp: { _container: appContainer.element } }),
}))

const HOME = '/_/pages/home'
const ABOUT = '/_/pages/about'
const COMPONENT = '/component/html_contents/c1'
const DRAFT = '/component/html_contents/c1-draft'
const OTHER = '/component/html_contents/c2'
const POSITION = '/_/component_positions/p1'
const SAM = { id: '/users/sam', name: 'Sam' }
const ALEX = { id: '/users/alex', name: 'Alex' }
const ME = { id: '/users/me', name: 'Me' }
const ids = ['0a1b2c3d-1111-4aaa-8bbb-000000000001', '0a1b2c3d-1111-4aaa-8bbb-000000000002', '0a1b2c3d-1111-4aaa-8bbb-000000000003']

let presence: Presence | undefined
const mounted: { unmount: () => void }[] = []
const registered: Array<[Cwa, string, Ref<HTMLElement[]>]> = []

function mockCwa() {
  const handlers: Record<string, Set<() => void>> = {}
  const state = reactive({ pageIri: HOME, loading: false })
  const selection = shallowRef<{ iri: string, domElements: Ref<HTMLElement[]> }>()
  const current = ref<string>()
  const cwa = {
    services: new CwaServices(),
    apiUrlBase: 'https://api.test',
    auth: { user: { '@id': ME.id } },
    cwaFetch: { fetch: vi.fn().mockResolvedValue(undefined) },
    resources: {
      displayPageIri: computed(() => state.pageIri),
      isLoading: computed(() => state.loading),
      pageDataIriOf: () => computed(() => undefined),
      findAllPublishableIris: (iri: string) => [COMPONENT, DRAFT].includes(iri) ? [COMPONENT, DRAFT] : [iri],
      findPublishedComponentIri: (iri: string) => computed(() => [COMPONENT, DRAFT].includes(iri) ? COMPONENT : iri),
      getResource: (iri: string) => computed(() => iri === POSITION ? { data: { component: COMPONENT } } : undefined),
    },
    resourcesManager: { isUpdating: () => false },
    admin: {
      resourceStackManager: { currentIri: computed(() => current.value ?? selection.value?.iri), currentStackItem: computed(() => selection.value), getClosestStackItemByType: () => undefined },
      eventBus: {
        on: vi.fn((event: string, handler: () => void) => {
          (handlers[event] ??= new Set()).add(handler)
        }),
        off: vi.fn((event: string, handler: () => void) => {
          handlers[event]?.delete(handler)
        }),
      },
    },
  }
  vi.spyOn(cwaComposable, 'useCwa').mockReturnValue(cwa as unknown as Cwa)
  setActivePinia(createPinia())
  presence = new Presence(cwa as unknown as Cwa, new ResourcesStore('test').useStore(), { currentRoute: computed(() => ({ path: '/', meta: {} })) } as unknown as Router, '0a1b2c3d-1111-4aaa-8bbb-00000000000f')
  presence.start(true)
  return { cwa: cwa as unknown as Cwa, state, selection, current, emit: (event: string) => handlers[event]?.forEach(handler => handler()) }
}

function arrive(clientId: string, user: { id: string, name?: string }, data: Record<string, unknown>) {
  presence!.receive({ '@type': 'CwaRealtimeEvent', 'v': 1, clientId, user, 'event': 'presence', 'data': { v: 1, state: 'selected', page: HOME, ...data }, 'sentAt': '2026-10-21T10:00:00Z', 'expiresAt': '2026-10-21T10:00:45Z' })
}

function register(cwa: Cwa, iri: string, elements: HTMLElement[]) {
  const instance = ref(elements)
  registerInstance(cwa, iri, instance)
  registered.push([cwa, iri, instance])
  return instance
}

async function mountOutlines() {
  const wrapper = mount(PeerOutlines, { global: { stubs: { teleport: true } } })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

function outlines(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('[data-testid="peer-outline"]')
}

function flags(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('[data-testid="peer-flag"]')
}

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  for (const [cwa, iri, elements] of registered.splice(0)) {
    unregisterInstance(cwa, iri, elements)
  }
  presence?.stop()
  presence = undefined
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('PeerOutlines (#429)', () => {
  test('mounts inside the app\'s own container, as the selection outline does', async () => {
    appContainer.element = document.createElement('div')
    document.body.appendChild(appContainer.element)
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    try {
      const wrapper = mount(PeerOutlines)
      mounted.push(wrapper)
      await flushPromises()
      const outline = document.querySelector('[data-testid="peer-outline"]')
      expect(outline).not.toBeNull()
      expect(appContainer.element.contains(outline)).toBe(true)
    }
    finally {
      appContainer.element.remove()
      appContainer.element = undefined
    }
  })

  test('outlines every on-screen copy of a component another admin on this page has selected, in their colour and with their name', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    register(cwa, DRAFT, [elementAt({ top: 300, left: 40, right: 240, bottom: 380 })])
    register(cwa, OTHER, [elementAt({ top: 0, left: 0, right: 5, bottom: 5 })])
    arrive(ids[0]!, SAM, { component: COMPONENT })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper).map(outline => outline.attributes('style'))).toStrictEqual([
      `top: 10px; left: 20px; width: 100px; height: 50px; outline-color: ${presenceColour(SAM.id)};`,
      `top: 300px; left: 40px; width: 200px; height: 80px; outline-color: ${presenceColour(SAM.id)};`,
    ])
    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam', 'Sam'])
  })

  test('this admin\'s other window is outlined in the neutral colour and called "You (other window)"', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, ME, { state: 'editing', component: COMPONENT, field: 'html' })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper)[0]!.attributes('style')).toContain(`outline-color: ${SELF_COLOUR}`)
    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['You (other window) is editing'])
  })

  test('an idle peer is not outlined, though it still has the component selected', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { state: 'idle', component: COMPONENT })
    arrive(ids[1]!, ALEX, { component: COMPONENT })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper)[0]!.attributes('style')).toContain(`outline-color: ${presenceColour(ALEX.id)}`)
    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Alex'])

    arrive(ids[1]!, ALEX, { state: 'idle', component: COMPONENT })
    await flushPromises()
    expect(outlines(wrapper)).toHaveLength(0)
  })

  test('a peer with only a position selected outlines that position', async () => {
    const { cwa } = mockCwa()
    register(cwa, POSITION, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { componentPosition: POSITION })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper)).toHaveLength(1)
  })

  test('says who is editing', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, componentPosition: POSITION, field: 'html' })

    const wrapper = await mountOutlines()

    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing'])
  })

  test('peers on another page, or only viewing, are not outlined', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { page: ABOUT, component: COMPONENT })
    arrive(ids[1]!, ALEX, { state: 'viewing' })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper)).toHaveLength(0)
  })

  test('several people on one component share one outline in the first one\'s colour, with every name once', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    arrive(ids[1]!, SAM, { component: COMPONENT })
    arrive(ids[2]!, ALEX, { state: 'editing', component: DRAFT })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper)).toHaveLength(1)
    expect(outlines(wrapper)[0]!.attributes('style')).toContain(`outline-color: ${presenceColour(SAM.id)}`)
    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam, Alex (editing)'])
  })

  test.each([
    { people: [SAM, ALEX], label: 'Sam and Alex are editing' },
    { people: [SAM, ALEX, { id: '/users/jo', name: 'Jo' }], label: 'Sam, Alex and Jo are editing' },
  ])('when everyone on a component is editing the flag says so once: $label', async ({ people, label }) => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 300, left: 20, right: 120, bottom: 360 })])
    people.forEach((user, index) => arrive(ids[index]!, user, { state: 'editing', component: COMPONENT }))

    const wrapper = await mountOutlines()

    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual([label])
  })

  test('the flag sits above the outline, or inside it where the admin header would cover it', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 80, left: 20, right: 120, bottom: 160 })])
    register(cwa, OTHER, [elementAt({ top: 300, left: 20, right: 120, bottom: 360 })])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    arrive(ids[1]!, ALEX, { component: OTHER })

    const wrapper = await mountOutlines()

    const [underHeader, clear] = flags(wrapper)
    expect(underHeader!.classes()).toContain('cwa:top-0')
    expect(underHeader!.classes()).not.toContain('cwa:bottom-full')
    expect(clear!.classes()).toContain('cwa:bottom-full')
    expect(clear!.classes()).not.toContain('cwa:top-0')
  })

  test('moving the pointer within the same outlined component measures nothing again', async () => {
    vi.useFakeTimers()
    const { cwa } = mockCwa()
    const element = elementAt({ top: 300, left: 20, right: 120, bottom: 360 })
    const [first, second] = [document.createElement('span'), document.createElement('span')]
    element.append(first, second)
    register(cwa, COMPONENT, [element])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    await mountOutlines()
    vi.advanceTimersByTime(3000)
    await nextTick()
    first.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await nextTick()
    const measured = vi.mocked(element.getBoundingClientRect).mock.calls.length

    second.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await nextTick()

    expect(vi.mocked(element.getBoundingClientRect).mock.calls.length).toBe(measured)
  })

  test('someone with no name is called "Someone"', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, { id: '/users/anon' }, { component: COMPONENT })

    const wrapper = await mountOutlines()

    expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Someone'])
  })

  test('the name flag fades after 3 seconds without a change in that peer\'s presence, and shows again when it changes', async () => {
    vi.useFakeTimers()
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    const wrapper = await mountOutlines()
    expect(flags(wrapper)[0]!.attributes('data-faded')).toBeUndefined()

    vi.advanceTimersByTime(3000)
    await nextTick()
    expect(flags(wrapper)[0]!.attributes('data-faded')).toBe('true')

    arrive(ids[0]!, SAM, { component: COMPONENT })
    await nextTick()
    expect(flags(wrapper)[0]!.attributes('data-faded')).toBe('true')

    arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html' })
    await nextTick()
    expect(flags(wrapper)[0]!.attributes('data-faded')).toBeUndefined()
  })

  test('a faded flag shows again while the pointer is over the outlined component, without blocking clicks', async () => {
    vi.useFakeTimers()
    const { cwa } = mockCwa()
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    const child = document.createElement('span')
    element.appendChild(child)
    register(cwa, COMPONENT, [element])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    const wrapper = await mountOutlines()
    vi.advanceTimersByTime(3000)
    await nextTick()

    child.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await nextTick()
    expect(flags(wrapper)[0]!.attributes('data-faded')).toBeUndefined()

    document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await nextTick()
    expect(flags(wrapper)[0]!.attributes('data-faded')).toBe('true')
    expect(outlines(wrapper)[0]!.classes()).toContain('cwa:pointer-events-none')
  })

  test('sits below this admin\'s own selection outline and is drawn apart from it', async () => {
    const { cwa } = mockCwa()
    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    arrive(ids[0]!, SAM, { component: COMPONENT })

    const wrapper = await mountOutlines()

    const classes = outlines(wrapper)[0]!.classes()
    expect(classes).toContain('cwa:z-peer-outline')
    expect(classes).not.toContain('cwa:z-manager-focus')
    expect(classes).not.toContain('cwa:outline-offset-4')
  })

  test('skips a copy whose elements have left the page', async () => {
    const { cwa } = mockCwa()
    const detached = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    detached.remove()
    register(cwa, COMPONENT, [detached])
    arrive(ids[0]!, SAM, { component: COMPONENT })

    const wrapper = await mountOutlines()

    expect(outlines(wrapper)).toHaveLength(0)
  })

  test('draws a copy that mounts later, and drops the outline when the peer moves on', async () => {
    const { cwa } = mockCwa()
    arrive(ids[0]!, SAM, { component: COMPONENT })
    const wrapper = await mountOutlines()
    expect(outlines(wrapper)).toHaveLength(0)

    register(cwa, COMPONENT, [elementAt({ top: 10, left: 20, right: 120, bottom: 60 })])
    await nextTick()
    expect(outlines(wrapper)).toHaveLength(1)

    arrive(ids[0]!, SAM, { state: 'viewing' })
    await nextTick()
    expect(outlines(wrapper)).toHaveLength(0)
  })

  test.each(['redrawFocus', 'resize', 'scroll', 'page'])('redraws on %s', async (trigger) => {
    const { cwa, emit, state } = mockCwa()
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 60 })
    register(cwa, COMPONENT, [element])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    const wrapper = await mountOutlines()
    element.getBoundingClientRect = vi.fn(() => ({ top: 400, left: 20, right: 120, bottom: 460 }) as DOMRect)

    if (trigger === 'redrawFocus') {
      emit('redrawFocus')
    }
    else if (trigger === 'page') {
      state.loading = true
    }
    else {
      window.dispatchEvent(new Event(trigger))
    }
    await nextTick()

    expect(outlines(wrapper)[0]!.attributes('style')).toContain('top: 400px')
  })

  test('redraws when an outlined component or the page changes size, as a component that fills in after its outline was drawn', async () => {
    const observers: { callback: () => void, observed: Element[], disconnect: ReturnType<typeof vi.fn> }[] = []
    vi.stubGlobal('ResizeObserver', class {
      observed: Element[] = []
      disconnect = vi.fn()
      constructor(public callback: () => void) {
        observers.push(this)
      }

      observe(element: Element) {
        this.observed.push(element)
      }
    })
    const { cwa } = mockCwa()
    const element = elementAt({ top: 10, left: 20, right: 120, bottom: 10 })
    register(cwa, COMPONENT, [element])
    arrive(ids[0]!, SAM, { component: COMPONENT })
    const wrapper = await mountOutlines()
    expect(observers[0]!.observed).toEqual(expect.arrayContaining([element, document.body]))

    element.getBoundingClientRect = vi.fn(() => ({ top: 38, left: 20, right: 120, bottom: 66 }) as DOMRect)
    observers[0]!.callback()
    await nextTick()

    expect(outlines(wrapper)[0]!.attributes('style')).toContain('top: 38px')
    wrapper.unmount()
    expect(observers[0]!.disconnect).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  describe('on the component you have selected', () => {
    const BOX = { top: 300, left: 100, right: 500, bottom: 400 }

    function fieldIn(element: HTMLElement, clientIds: string[], rect: { top: number, left: number, right: number, bottom: number }) {
      const field = elementAt(rect)
      field.dataset.cwaPeerField = clientIds.join(' ')
      field.getClientRects = () => [field.getBoundingClientRect()] as unknown as DOMRectList
      element.appendChild(field)
      return field
    }

    function dots(wrapper: ReturnType<typeof mount>) {
      return wrapper.findAll('[data-testid="peer-dot"]').map(dot => dot.element as HTMLElement).map(({ style }) => [style.left, style.top, style.backgroundColor])
    }

    async function selected(box = BOX) {
      const mocked = mockCwa()
      const element = elementAt(box)
      const instance = register(mocked.cwa, COMPONENT, [element])
      mocked.selection.value = { iri: COMPONENT, domElements: instance }
      return { ...mocked, element, instance }
    }

    test('a peer gets one flag above your own outline and dimming, and a dot on its corner, with no second outline', async () => {
      const { element } = await selected()
      arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html' })

      const wrapper = await mountOutlines()

      expect(outlines(wrapper)).toHaveLength(0)
      expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing'])
      const marks = wrapper.get('[data-testid="selected-peers"]')
      expect(marks.classes()).toEqual(expect.arrayContaining(['cwa:z-peer-flag', 'cwa:pointer-events-none']))
      expect(marks.attributes()).toHaveProperty('data-cwa-peer-outline')
      expect((flags(wrapper)[0]!.element as HTMLElement).style.top).toBe('291px')
      expect(dots(wrapper)).toStrictEqual([['95px', '295px', presenceColour(SAM.id)]])
      expect(element.getAttribute('data-cwa-peers')).toBe('selected')
    })

    test('the dot stays once the flag has faded', async () => {
      vi.useFakeTimers()
      await selected()
      arrive(ids[0]!, SAM, { component: COMPONENT })
      const wrapper = await mountOutlines()

      vi.advanceTimersByTime(3000)
      await nextTick()

      expect(flags(wrapper)[0]!.attributes('data-faded')).toBe('true')
      expect(dots(wrapper)).toHaveLength(1)
    })

    test('under the admin header the flag goes inside the component, and the dot stays below the header while a tall component is scrolled', async () => {
      await selected({ top: -500, left: 0, right: 390, bottom: 900 })
      arrive(ids[0]!, SAM, { component: COMPONENT })

      const wrapper = await mountOutlines()

      expect((flags(wrapper)[0]!.element as HTMLElement).style.top).toBe('-498px')
      expect(dots(wrapper).map(([left, top]) => [left, top])).toStrictEqual([['7px', '81px']])
    })

    test('with several fields on the page the dot is on the one the peer is in, and a peer in none of them keeps the component\'s', async () => {
      const { element } = await selected()
      fieldIn(element, [ids[0]!], { top: 350, left: 120, right: 480, bottom: 390 })
      arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html' })
      const wrapper = await mountOutlines()
      expect(dots(wrapper)).toStrictEqual([['115px', '345px', presenceColour(SAM.id)]])

      arrive(ids[1]!, ALEX, { component: COMPONENT })
      await nextTick()

      expect(dots(wrapper)).toStrictEqual([['95px', '295px', presenceColour(ALEX.id)], ['115px', '345px', presenceColour(SAM.id)]])
      expect(flags(wrapper)).toHaveLength(1)
    })

    test('someone in a field of it from another page, as with a layout\'s text, is shown too, but not once you deselect it', async () => {
      const { selection, element } = await selected()
      arrive(ids[0]!, SAM, { page: ABOUT, state: 'editing', component: COMPONENT, field: 'html' })
      const wrapper = await mountOutlines()
      expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing'])

      selection.value = undefined
      await nextTick()

      expect(flags(wrapper)).toHaveLength(0)
      expect(element.hasAttribute('data-cwa-peers')).toBe(false)
    })

    describe('a peer in the other version (#855)', () => {
      test('names the draft in the flag of a peer editing it while you have the published version', async () => {
        await selected()
        arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html', version: 'draft' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing the draft'])
      })

      test('says a peer with only the draft selected has it open', async () => {
        await selected()
        arrive(ids[0]!, SAM, { component: COMPONENT, version: 'draft' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam has the draft open'])
      })

      test('names the published version while you have the draft', async () => {
        const { current } = await selected()
        current.value = DRAFT
        arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html', version: 'published' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing the published version'])
      })

      test('keeps today\'s flag for a peer in the same version', async () => {
        await selected()
        arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html', version: 'published' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing'])
      })

      test('names the version beside each person in the other one, in a list with someone in yours', async () => {
        await selected()
        arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html', version: 'draft' })
        arrive(ids[1]!, ALEX, { component: COMPONENT, version: 'published' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam (editing the draft), Alex'])
      })

      test('names your other window in the draft as the note does', async () => {
        await selected()
        arrive(ids[0]!, ME, { state: 'editing', component: COMPONENT, field: 'html', version: 'draft' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['You\'re editing the draft in another window'])
      })

      test('with the position selected at the same box you are in the draft the page shows, as with the component', async () => {
        const mocked = mockCwa()
        const element = elementAt(BOX)
        register(mocked.cwa, COMPONENT, [element])
        mocked.selection.value = { iri: POSITION, domElements: ref([element]) }
        arrive(ids[0]!, SAM, { state: 'editing', component: COMPONENT, field: 'html', version: 'published' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing the published version'])
      })

      test('shows the flag again when a peer only switches version', async () => {
        vi.useFakeTimers()
        await selected()
        arrive(ids[0]!, SAM, { component: COMPONENT, version: 'published' })
        const wrapper = await mountOutlines()
        vi.advanceTimersByTime(3000)
        await nextTick()
        expect(flags(wrapper)[0]!.attributes('data-faded')).toBe('true')

        arrive(ids[0]!, SAM, { component: COMPONENT, version: 'draft' })
        await nextTick()

        expect(flags(wrapper)[0]!.attributes('data-faded')).toBeUndefined()
        expect(flags(wrapper)[0]!.text()).toBe('Sam has the draft open')
      })

      test('a peer outlined elsewhere on the page is named as before, whatever version they are in', async () => {
        const { cwa } = await selected()
        register(cwa, OTHER, [elementAt({ top: 600, left: 100, right: 500, bottom: 700 })])
        arrive(ids[0]!, SAM, { state: 'editing', component: OTHER, field: 'html', version: 'draft' })

        const wrapper = await mountOutlines()

        expect(flags(wrapper).map(flag => flag.text())).toStrictEqual(['Sam is editing'])
      })
    })

    test('a peer elsewhere on the page keeps their outline, under your selection', async () => {
      const { cwa } = await selected()
      const other = elementAt({ top: 600, left: 100, right: 500, bottom: 700 })
      register(cwa, OTHER, [other])
      arrive(ids[0]!, SAM, { component: OTHER })

      const wrapper = await mountOutlines()

      expect(outlines(wrapper)).toHaveLength(1)
      expect(wrapper.find('[data-testid="selected-peers"]').exists()).toBe(false)
      expect(other.getAttribute('data-cwa-peers')).toBe('')
      wrapper.unmount()
      expect(other.hasAttribute('data-cwa-peers')).toBe(false)
    })

    test('the name on a peer\'s text cursor is placed again when the text changes, a font loads or the page scrolls', async () => {
      const fonts = new EventTarget()
      Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
      const { element } = await selected()
      element.innerHTML = '<div contenteditable="true"><p><span contenteditable="false" data-remote-cursor="sam"><span>Sam</span></span></p></div>'
      const caret = element.querySelector<HTMLElement>('[data-remote-cursor]')!
      const placeAt = (editor: number, top: number) => {
        element.querySelector('div')!.getBoundingClientRect = () => ({ top: editor, bottom: editor + 100 }) as DOMRect
        caret.getBoundingClientRect = () => ({ top, bottom: top + 20 }) as DOMRect
        caret.firstElementChild!.getBoundingClientRect = () => ({ height: 15 }) as DOMRect
      }
      placeAt(300, 304)
      await mountOutlines()
      expect(caret.dataset.cwaCaretLabel).toBe('below')

      placeAt(300, 332)
      element.querySelector('p')!.append('typed')
      await vi.waitFor(() => expect(caret.dataset.cwaCaretLabel).toBe('above'))

      placeAt(300, 304)
      fonts.dispatchEvent(new Event('loadingdone'))
      await nextTick()
      expect(caret.dataset.cwaCaretLabel).toBe('below')

      placeAt(300, 332)
      window.dispatchEvent(new Event('scroll'))
      await nextTick()
      expect(caret.dataset.cwaCaretLabel).toBe('above')
      Reflect.deleteProperty(document, 'fonts')
    })

    test('makes way for an editor\'s text menu while text in it is selected', async () => {
      const { element } = await selected()
      element.textContent = 'Some text'
      arrive(ids[0]!, SAM, { component: COMPONENT })
      const wrapper = await mountOutlines()
      const getSelection = vi.spyOn(document, 'getSelection').mockReturnValue({ isCollapsed: false, anchorNode: element.firstChild } as unknown as Selection)

      document.dispatchEvent(new Event('selectionchange'))
      await nextTick()
      expect(wrapper.find('[data-testid="selected-peers"]').exists()).toBe(false)

      getSelection.mockReturnValue({ isCollapsed: true, anchorNode: element.firstChild } as unknown as Selection)
      document.dispatchEvent(new Event('selectionchange'))
      await nextTick()
      expect(wrapper.find('[data-testid="selected-peers"]').exists()).toBe(true)
    })
  })

  test('stops listening once unmounted', async () => {
    const { cwa } = mockCwa()
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    const documentRemoveSpy = vi.spyOn(document, 'removeEventListener')
    const wrapper = mount(PeerOutlines, { global: { stubs: { teleport: true } } })
    const [[, redrawHandler]] = vi.mocked(cwa.admin.eventBus.on).mock.calls as any

    wrapper.unmount()

    expect(cwa.admin.eventBus.off).toHaveBeenCalledWith('redrawFocus', redrawHandler)
    expect(removeSpy).toHaveBeenCalledWith('resize', redrawHandler)
    expect(removeSpy).toHaveBeenCalledWith('scroll', redrawHandler, true)
    expect(documentRemoveSpy).toHaveBeenCalledWith('mouseover', expect.any(Function))
  })
})
