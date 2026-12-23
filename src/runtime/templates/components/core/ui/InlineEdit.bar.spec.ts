// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import type { Ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import InlineEdit from './InlineEdit.vue'
import ManagerTab from '../../ui/ManagerTab.vue'
import Input from '../../ui/Input.vue'

const store = vi.hoisted(() => ({ resources: {} as Record<string, { data: Record<string, unknown> }> }))
const selected = vi.hoisted(() => ({ iri: undefined as unknown as { value: string } }))
const saves = vi.hoisted(() => [] as { endpoint: string, data: Record<string, unknown>, answer: (resource?: unknown) => void }[])

vi.mock('#cwa/composables/cwa', async () => {
  const { computed, reactive } = await vi.importActual<typeof import('vue')>('vue')
  const { CwaServices } = await import('#cwa/cwa-services')
  const cwa = {
    services: new CwaServices(),
    admin: { isEditing: true, resourceStackManager: { currentIri: computed(() => selected.iri.value), forcePublishedVersion: computed(() => undefined) } },
    resources: {
      getResource: (iri: string) => computed(() => store.resources[iri]),
      findAllPublishableIris: () => [],
      isIriPublishableEquivalent: () => false,
    },
    resourcesManager: {
      isBusy: () => false,
      getWaitForRequestPromise: () => Promise.resolve(),
      registerPendingUpdate: () => () => {},
      updateResource: (event: { endpoint: string, data: Record<string, unknown> }) => new Promise((resolve) => {
        saves.push({ ...event, answer: resolve })
      }),
    },
  }
  store.resources = reactive({})
  selected.iri = reactive({ value: '/component/title' })
  return { useCwa: () => cwa }
})
vi.mock('#cwa/resources/realtime-view', async () => {
  const { shallowRef } = await vi.importActual<typeof import('vue')>('vue')
  return { realtimeView: () => ({ view: shallowRef(undefined), load: () => Promise.resolve(undefined) }) }
})
vi.mock('#cwa/resources/field-state-writer', () => ({ writeFieldStates: () => {} }))

enableAutoUnmount(afterEach)

const PageTitle = defineComponent({
  props: { iri: { type: String, required: true }, field: { type: String, default: 'title' } },
  setup(props) {
    const title = useCwaResourceModel<string>(ref(props.iri) as Ref<string>, props.field)
    return () => h(InlineEdit, { model: title, label: 'Title' })
  },
})

function mountPageAndBar(pageIri: Ref<string>, pageField = 'title') {
  return mount(defineComponent({
    setup: () => () => [
      h(PageTitle, { iri: pageIri.value, field: pageField, key: pageIri.value }),
      h(ManagerTab, () => [h(Input, { label: 'Title', field: 'title' })]),
    ],
  }), { attachTo: document.body })
}

async function typeOnPage(wrapper: ReturnType<typeof mountPageAndBar>, text: string) {
  let editor = wrapper.find<HTMLElement>('[data-testid="inline-edit-editor"]')
  if (!editor.exists()) {
    await wrapper.get('[data-testid="inline-edit-value"]').trigger('click')
    await flushPromises()
    editor = wrapper.get<HTMLElement>('[data-testid="inline-edit-editor"]')
  }
  editor.element.textContent = text
  await editor.trigger('input')
  await nextTick()
}

function barValue(wrapper: ReturnType<typeof mountPageAndBar>) {
  return wrapper.get<HTMLInputElement>('[data-cwa-field="title"] input').element.value
}

describe('the bar\'s field follows typing on the page (#644)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    saves.length = 0
    for (const key of Object.keys(store.resources)) {
      Reflect.deleteProperty(store.resources, key)
    }
    store.resources['/component/title'] = { data: { '@id': '/component/title', 'title': 'Kitchens' } }
    selected.iri.value = '/component/title'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('each keystroke typed on the page shows in the bar at once, and still while its save has not answered', async () => {
    const wrapper = mountPageAndBar(ref('/component/title'))
    expect(barValue(wrapper)).toBe('Kitchens')

    await typeOnPage(wrapper, 'Kitchens b')
    expect(barValue(wrapper)).toBe('Kitchens b')

    await typeOnPage(wrapper, 'Kitchens by us')
    expect(barValue(wrapper)).toBe('Kitchens by us')

    vi.advanceTimersByTime(300)
    await flushPromises()
    expect(saves).toHaveLength(1)
    expect(saves[0]!.data).toEqual({ title: 'Kitchens by us' })
    expect(barValue(wrapper)).toBe('Kitchens by us')
  })

  test('the bar sends nothing of its own for text typed on the page, so one request is in flight', async () => {
    const wrapper = mountPageAndBar(ref('/component/title'))

    await typeOnPage(wrapper, 'Kitchens by us')
    vi.advanceTimersByTime(300)
    await flushPromises()
    await typeOnPage(wrapper, 'Kitchens by us, for you')
    vi.advanceTimersByTime(300)
    await flushPromises()

    expect(saves).toHaveLength(1)
    expect(barValue(wrapper)).toBe('Kitchens by us, for you')

    store.resources['/component/title'] = { data: { '@id': '/component/title', 'title': 'Kitchens by us' } }
    saves[0]!.answer(store.resources['/component/title']!.data)
    await flushPromises()

    expect(saves).toHaveLength(2)
    expect(saves[1]!.data).toEqual({ title: 'Kitchens by us, for you' })
    expect(barValue(wrapper)).toBe('Kitchens by us, for you')
  })

  test('once the save that made a draft lands, typing on the page into the draft still shows in the bar, now on the draft (draft and published as one)', async () => {
    const pageIri = ref('/component/title')
    const wrapper = mountPageAndBar(pageIri)

    await typeOnPage(wrapper, 'Kitchens by us')
    vi.advanceTimersByTime(300)
    await flushPromises()
    await typeOnPage(wrapper, 'Kitchens by us, for')

    store.resources['/component/title-draft'] = { data: { '@id': '/component/title-draft', 'title': 'Kitchens by us' } }
    saves[0]!.answer(store.resources['/component/title-draft']!.data)
    await flushPromises()
    selected.iri.value = '/component/title-draft'
    await nextTick()

    expect(barValue(wrapper)).toBe('Kitchens by us, for')
  })

  test('a page editor mounted after the bar has shown its field, as when the page swaps to the draft, still shows its typing in the bar', async () => {
    const pageIri = ref('/component/title')
    const wrapper = mountPageAndBar(pageIri)
    store.resources['/component/title-draft'] = { data: { '@id': '/component/title-draft', 'title': 'Kitchens' } }
    selected.iri.value = '/component/title-draft'
    await nextTick()
    expect(barValue(wrapper)).toBe('Kitchens')

    pageIri.value = '/component/title-draft'
    await nextTick()
    await typeOnPage(wrapper, 'Kitchens by us')

    expect(barValue(wrapper)).toBe('Kitchens by us')
  })

  test('typing in another field of the same resource on the page leaves the bar\'s field as it is', async () => {
    store.resources['/component/title'] = { data: { '@id': '/component/title', 'title': 'Kitchens', 'subtitle': 'Made here' } }
    const wrapper = mountPageAndBar(ref('/component/title'), 'subtitle')

    await typeOnPage(wrapper, 'Made here by us')

    expect(barValue(wrapper)).toBe('Kitchens')
  })
})
