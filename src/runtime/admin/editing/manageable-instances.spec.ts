import { describe, expect, test, vi } from 'vitest'
import { nextTick, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { allInstances, inSelectedComponent, instancesAt, instancesOf, registerInstance, registeredIriOf, SELECT_GIVE_UP_MS, selectOnPage, unregisterInstance } from './manageable-instances'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

const DRAFT_IRI = '/component/html_contents/draft'
const PUBLISHED_IRI = '/component/html_contents/published'

function buildCwa(publishable: Record<string, string[]> = {}) {
  return {
    resources: {
      findAllPublishableIris: vi.fn((iri: string) => publishable[iri] ?? [iri]),
      currentResources: {},
    },
    services: new CwaServices(),
  } as unknown as Cwa
}

function elements(): Ref<HTMLElement[]> {
  return ref([{} as HTMLElement])
}

describe('manageable instances', () => {
  test('lists every mounted instance of an IRI', () => {
    const $cwa = buildCwa()
    const first = elements()
    const second = elements()
    registerInstance($cwa, '/component/a', first)
    registerInstance($cwa, '/component/a', second)
    registerInstance($cwa, '/component/b', elements())

    const instances = instancesOf($cwa, '/component/a')

    expect(instances).toHaveLength(2)
    expect(instances[0]).toBe(first)
    expect(instances[1]).toBe(second)
  })

  test('an instance of the draft and of the published component are listed together', () => {
    const $cwa = buildCwa({ [DRAFT_IRI]: [PUBLISHED_IRI, DRAFT_IRI] })
    const draft = elements()
    const published = elements()
    registerInstance($cwa, DRAFT_IRI, draft)
    registerInstance($cwa, PUBLISHED_IRI, published)

    const instances = instancesOf($cwa, DRAFT_IRI)

    expect(instances).toHaveLength(2)
    expect(instances).toContain(draft)
    expect(instances).toContain(published)
    expect($cwa.resources.findAllPublishableIris).toHaveBeenCalledWith(DRAFT_IRI)
  })

  test('names the IRI an instance registered under, draft and published as one, so it can be selected by it (#461)', () => {
    const $cwa = buildCwa({ [DRAFT_IRI]: [PUBLISHED_IRI, DRAFT_IRI] })
    const published = elements()
    registerInstance($cwa, PUBLISHED_IRI, published)

    expect(registeredIriOf($cwa, DRAFT_IRI)).toBe(PUBLISHED_IRI)
    unregisterInstance($cwa, PUBLISHED_IRI, published)
    expect(registeredIriOf($cwa, DRAFT_IRI)).toBeUndefined()
  })

  test('an unmounted instance is no longer listed', () => {
    const $cwa = buildCwa()
    const first = elements()
    const second = elements()
    registerInstance($cwa, '/component/a', first)
    registerInstance($cwa, '/component/a', second)

    unregisterInstance($cwa, '/component/a', first)

    const instances = instancesOf($cwa, '/component/a')
    expect(instances).toHaveLength(1)
    expect(instances[0]).toBe(second)
  })

  test('lists nothing without an IRI', () => {
    const $cwa = buildCwa()
    registerInstance($cwa, '/component/a', elements())

    expect(instancesOf($cwa, undefined)).toEqual([])
    expect($cwa.resources.findAllPublishableIris).not.toHaveBeenCalled()
  })

  test('instances are kept apart per Cwa instance', () => {
    const $cwa = buildCwa()
    registerInstance(buildCwa(), '/component/a', elements())

    expect(instancesOf($cwa, '/component/a')).toEqual([])
  })

  test('a watcher of the instances hears when one is registered or unregistered', () => {
    const $cwa = buildCwa()
    const listener = vi.fn()
    const stop = watch(() => allInstances($cwa), listener, { flush: 'sync' })
    const first = elements()

    registerInstance($cwa, '/component/a', first)
    expect(listener).toHaveBeenCalledTimes(1)

    registerInstance($cwa, '/component/a', first)
    unregisterInstance($cwa, '/component/a', elements())
    expect(listener).toHaveBeenCalledTimes(1)

    unregisterInstance($cwa, '/component/a', first)
    expect(listener).toHaveBeenCalledTimes(2)

    stop()
    registerInstance($cwa, '/component/a', first)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  test('a watcher of one Cwa instance does not hear another\'s instances', () => {
    const listener = vi.fn()
    const $cwa = buildCwa()
    watch(() => allInstances($cwa), listener, { flush: 'sync' })

    registerInstance(buildCwa(), '/component/a', elements())

    expect(listener).not.toHaveBeenCalled()
    registerInstance($cwa, '/component/a', elements())
    expect(listener).toHaveBeenCalledOnce()
  })

  test('a watcher of one IRI\'s instances hears that IRI change, draft and published as one, and not another IRI', () => {
    const $cwa = buildCwa({ [DRAFT_IRI]: [PUBLISHED_IRI, DRAFT_IRI] })
    const listener = vi.fn()
    watch(() => instancesOf($cwa, DRAFT_IRI).length, listener, { flush: 'sync' })

    registerInstance($cwa, '/component/other', elements())
    expect(listener).not.toHaveBeenCalled()

    registerInstance($cwa, PUBLISHED_IRI, elements())
    expect(listener).toHaveBeenCalledWith(1, 0, expect.anything())
  })

  test('instancesAt lists every instance holding a node, with its IRI, for the hover outline to pick the innermost', () => {
    const $cwa = buildCwa()
    const inner = document.createElement('p')
    const outer = document.createElement('section')
    outer.append(inner)
    const node = document.createTextNode('text')
    inner.append(node)
    const outerElements = ref([outer])
    const innerElements = ref([inner])
    registerInstance($cwa, '/_/component_positions/p1', outerElements)
    registerInstance($cwa, '/component/inner', innerElements)
    registerInstance($cwa, '/component/elsewhere', ref([document.createElement('div')]))

    expect(instancesAt($cwa, node)).toEqual([
      { iri: '/_/component_positions/p1', elements: outerElements },
      { iri: '/component/inner', elements: innerElements },
    ])
  })
})

describe('whether a tap is in the component already selected', () => {
  function page() {
    const $cwa = buildCwa({ [PUBLISHED_IRI]: [DRAFT_IRI, PUBLISHED_IRI], [DRAFT_IRI]: [DRAFT_IRI, PUBLISHED_IRI] }) as any
    const [outer, inner, copy] = [0, 1, 2].map(() => ref([document.createElement('div')]))
    outer!.value[0]!.append(inner!.value[0]!)
    registerInstance($cwa, '/_/component_positions/p1', inner!)
    registerInstance($cwa, '/component/outer', outer!)
    registerInstance($cwa, DRAFT_IRI, inner!)
    registerInstance($cwa, DRAFT_IRI, copy!)
    const select = (iri?: string, domElements = inner!) => {
      $cwa.admin = { resourceStackManager: { currentStackItem: ref(iri && { iri, domElements }) } }
      return $cwa as Cwa
    }
    return { select, outer: outer!, inner: inner!, copy: copy! }
  }

  test('its own elements are, draft and live as one', () => {
    const { select, inner } = page()
    expect(inSelectedComponent(select(DRAFT_IRI), inner.value[0]!)).toBe(true)
    expect(inSelectedComponent(select(PUBLISHED_IRI), inner.value[0]!)).toBe(true)
  })

  test('a component inside it, another copy of it, its own position being selected, and nothing selected are not', () => {
    const { select, inner, outer, copy } = page()
    expect(inSelectedComponent(select('/component/outer', outer), inner.value[0]!)).toBe(false)
    expect(inSelectedComponent(select(DRAFT_IRI), copy.value[0]!)).toBe(false)
    expect(inSelectedComponent(select('/_/component_positions/p1'), inner.value[0]!)).toBe(false)
    expect(inSelectedComponent(select(), inner.value[0]!)).toBe(false)
  })
})

describe('selecting a component on the page from outside it (the unpublished list, a failed save\'s Show me)', () => {
  function host(isEditing: boolean, publishable: Record<string, string[]> = {}) {
    const $cwa = buildCwa(publishable) as any
    $cwa.admin = { isEditing, toggleEdit: vi.fn((on: boolean) => ($cwa.admin.isEditing = on)), eventBus: { emit: vi.fn() } }
    return $cwa
  }

  test('while editing, it selects the instance on screen by the IRI it is registered under at once, and scrolls its first element to the middle', () => {
    const $cwa = host(true, { [DRAFT_IRI]: [DRAFT_IRI, PUBLISHED_IRI] })
    const comment = { nodeType: 8 } as unknown as HTMLElement
    const element = { nodeType: 1, scrollIntoView: vi.fn() } as unknown as HTMLElement
    registerInstance($cwa, PUBLISHED_IRI, ref([comment, element]))

    expect(selectOnPage($cwa, DRAFT_IRI)).toBe(true)

    expect($cwa.admin.toggleEdit).not.toHaveBeenCalled()
    expect($cwa.admin.eventBus.emit).toHaveBeenCalledWith('selectResource', PUBLISHED_IRI)
    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
  })

  test('outside edit mode it turns edit mode on and waits for the draft to replace the live version on the page before selecting it, as the live one is about to go', async () => {
    const $cwa = host(false, { [DRAFT_IRI]: [DRAFT_IRI, PUBLISHED_IRI] })
    registerInstance($cwa, PUBLISHED_IRI, elements())

    expect(selectOnPage($cwa, DRAFT_IRI)).toBe(true)
    expect($cwa.admin.toggleEdit).toHaveBeenCalledWith(true)
    await nextTick()
    expect($cwa.admin.eventBus.emit).not.toHaveBeenCalled()

    const draft = { nodeType: 1, scrollIntoView: vi.fn() } as unknown as HTMLElement
    registerInstance($cwa, DRAFT_IRI, ref([draft]))
    await nextTick()

    expect($cwa.admin.eventBus.emit).toHaveBeenCalledExactlyOnceWith('selectResource', DRAFT_IRI)
    expect(draft.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
  })

  test('outside edit mode, when no draft shows within a second, it selects what is on the page', async () => {
    vi.useFakeTimers()
    try {
      const $cwa = host(false, { [DRAFT_IRI]: [DRAFT_IRI, PUBLISHED_IRI] })
      registerInstance($cwa, PUBLISHED_IRI, elements())

      selectOnPage($cwa, DRAFT_IRI)
      vi.advanceTimersByTime(999)
      expect($cwa.admin.eventBus.emit).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)

      expect($cwa.admin.eventBus.emit).toHaveBeenCalledExactlyOnceWith('selectResource', PUBLISHED_IRI)
      registerInstance($cwa, DRAFT_IRI, elements())
      await nextTick()
      expect($cwa.admin.eventBus.emit).toHaveBeenCalledOnce()
    }
    finally {
      vi.useRealTimers()
    }
  })

  test('outside edit mode a component never published, which shows only while editing, turns edit mode on and is selected once its elements are there', async () => {
    const $cwa = host(false)
    $cwa.resources.currentResources = { [DRAFT_IRI]: {} }
    const missing = vi.fn()

    expect(selectOnPage($cwa, DRAFT_IRI, missing)).toBe(true)
    expect($cwa.admin.toggleEdit).toHaveBeenCalledWith(true)
    const shown = ref<HTMLElement[]>([])
    registerInstance($cwa, DRAFT_IRI, shown)
    await nextTick()
    expect($cwa.admin.eventBus.emit).not.toHaveBeenCalled()

    const element = { nodeType: 1, scrollIntoView: vi.fn() } as unknown as HTMLElement
    shown.value = [element]
    await nextTick()
    expect($cwa.admin.eventBus.emit).toHaveBeenCalledExactlyOnceWith('selectResource', DRAFT_IRI)
    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    expect(missing).not.toHaveBeenCalled()
  })

  test.each([
    ['still editing, it says so once', true, 1],
    ['the admin has pressed Done, it says nothing', false, 0],
  ])('a draft on the page that never shows selects nothing, and with %s', (_, editing, calls) => {
    vi.useFakeTimers()
    try {
      const $cwa = host(false)
      $cwa.resources.currentResources = { [DRAFT_IRI]: {} }
      const missing = vi.fn()

      selectOnPage($cwa, DRAFT_IRI, missing)
      vi.advanceTimersByTime(SELECT_GIVE_UP_MS - 1)
      expect(missing).not.toHaveBeenCalled()
      $cwa.admin.isEditing = editing
      vi.advanceTimersByTime(1)
      expect(missing).toHaveBeenCalledTimes(calls)
      expect($cwa.admin.eventBus.emit).not.toHaveBeenCalled()
    }
    finally {
      vi.useRealTimers()
    }
  })

  test('while editing, a draft that is not showing says so at once', () => {
    const missing = vi.fn()
    expect(selectOnPage(host(true), DRAFT_IRI, missing)).toBe(false)
    expect(missing).toHaveBeenCalledOnce()
  })

  test('a component not on screen selects nothing and leaves edit mode as it was', () => {
    const $cwa = host(false)

    $cwa.resources.currentResources = { [DRAFT_IRI]: {} }

    expect(selectOnPage($cwa, '/component/elsewhere')).toBe(false)

    expect($cwa.admin.toggleEdit).not.toHaveBeenCalled()
    expect($cwa.admin.eventBus.emit).not.toHaveBeenCalled()
  })
})
