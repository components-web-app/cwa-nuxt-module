// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { useCwaManagerPanel, useCwaManagerPanelView } from '#cwa/composables/cwa-manager-panel'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { CwaManagerPanelArea, createCwaEditHolds, createCwaFieldSaverDouble, createCwaResourceModelDouble, createCwaServices } from '../../src/runtime/test-utils'
import type { CwaEditHolds, CwaFieldSaverDouble, CwaResourceModelDouble } from '../../src/runtime/test-utils'
import TestEditor from '../../playground/app/components/TestEditor.vue'
import { editingCwa } from './realtime-harness'

const kit = vi.hoisted(() => ({ cwa: undefined as unknown, saver: undefined as unknown as (...args: unknown[]) => unknown, model: undefined as unknown as (...args: unknown[]) => unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => kit.cwa }))
vi.mock('#cwa/composables/cwa-field-saver', () => ({ useCwaFieldSaver: (...args: unknown[]) => kit.saver(...args) }))
vi.mock('#cwa/composables/cwa-resource-model', () => ({ useCwaResourceModel: (...args: unknown[]) => kit.model(...args) }))
vi.mock('#app/nuxt', () => ({ useNuxtApp: () => ({ vueApp: { _container: null } }) }))
vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/ComponentFocus.vue', () => ({
  default: { name: 'ComponentFocus', render: () => null },
}))

const LIVE = '/component/html_contents/live'
const DRAFT = '/component/html_contents/draft'
const OTHER = '/component/titles/other'
const mounted: VueWrapper[] = []
const savers: CwaFieldSaverDouble[] = []
const models: CwaResourceModelDouble<string>[] = []
let holds: CwaEditHolds | undefined

kit.saver = (iri, _field, options) => {
  const saver = createCwaFieldSaverDouble(iri as () => string | undefined, options as Parameters<typeof createCwaFieldSaverDouble>[1])
  savers.push(saver)
  return saver
}
kit.model = (iri, field) => {
  const model = createCwaResourceModelDouble<string>(iri as Ref<string | undefined>, field as string, { value: '<p>Stored</p>', holds })
  models.push(model)
  return model
}

beforeEach(() => {
  savers.length = 0
  models.length = 0
  holds = undefined
})

afterEach(() => {
  mounted.splice(0).reverse().forEach(wrapper => wrapper.unmount())
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('CwaManagerPanelArea: a component\'s panel, opened with useCwaManagerPanel, as the manager bar shows it', () => {
  function bar() {
    const selection = shallowRef<{ iri: string, domElements: Ref<HTMLElement[]> } | undefined>({ iri: DRAFT, domElements: ref([]) })
    kit.cwa = {
      services: createCwaServices(),
      admin: { resourceStackManager: { currentStackItem: selection } },
      resources: { isIriPublishableEquivalent: () => false },
    }
    const shown = ref(false)
    const view = ref(false)
    const Contents = defineComponent({
      props: { word: { type: String, required: true } },
      setup(props) {
        useCwaManagerPanelView(view, 'Link')
        return () => h('p', { 'data-testid': 'contents' }, props.word)
      },
    })
    const opener = mount(defineComponent(() => {
      useCwaManagerPanel(shown, { title: 'Text', component: Contents, props: () => ({ word: 'Bold' }) })
      return () => null
    }), { attachTo: document.body })
    const area = mount(CwaManagerPanelArea, { attachTo: document.body })
    mounted.push(opener, area)
    const title = () => area.find('[data-testid="manager-panel-title"]').exists() ? area.get('[data-testid="manager-panel-title"]').text() : undefined
    return { area, shown, view, selection, title, back: () => area.get('[data-testid="manager-panel-back"]') }
  }

  test('shows nothing until the component opens its panel, then its title and its contents with their props', async () => {
    const { area, shown, title } = bar()
    const closed = title()

    shown.value = true
    await nextTick()

    expect([closed, title(), area.get('[data-testid="contents"]').text()]).toEqual([undefined, 'Text', 'Bold'])
  })

  test('Close ends the panel and turns the component\'s shown off', async () => {
    const { shown, title, back } = bar()
    shown.value = true
    await nextTick()

    expect(back().attributes('aria-label')).toBe('Close Text')
    await back().trigger('click')

    expect([title(), shown.value]).toEqual([undefined, false])
  })

  test('a view opened inside the panel takes its title, and Back returns to the panel', async () => {
    const { shown, view, title, back } = bar()
    shown.value = true
    await nextTick()
    view.value = true
    await nextTick()
    const opened = [title(), back().attributes('aria-label')]

    await back().trigger('click')

    expect([opened, title(), view.value, shown.value]).toEqual([['Link', 'Back to Text'], 'Text', false, true])
  })

  test('selecting another component closes it, as the bar does', async () => {
    const { shown, selection, title } = bar()
    shown.value = true
    await nextTick()

    selection.value = { iri: OTHER, domElements: ref([]) }
    await nextTick()

    expect([title(), shown.value]).toEqual([undefined, false])
  })

  test('the area unmounting closes it', async () => {
    const { area, shown } = bar()
    shown.value = true
    await nextTick()

    area.unmount()
    mounted.splice(mounted.indexOf(area), 1)

    expect(shown.value).toBe(false)
  })
})

describe('the field saver and field model doubles, driving the playground\'s test editor', () => {
  function page(transport: 'model' | 'saver') {
    const harness = editingCwa({ isAdmin: ref(true) })
    kit.cwa = harness.$cwa
    Object.assign(harness.$cwa.resources as object, {
      findPublishedComponentIri: (iri: string) => computed(() => harness.store.current.byId[iri]?.data?.publishedResource as string | undefined ?? iri),
      isNewResource: () => false,
    })
    harness.seed({ '@id': LIVE, '@type': 'HtmlContent', 'html': '<p>Live</p>', '_metadata': { persisted: true } } as CwaResource)
    harness.seed({ '@id': DRAFT, '@type': 'HtmlContent', 'html': '<p>Stored</p>', 'publishedResource': LIVE, '_metadata': { persisted: true } } as CwaResource)
    harness.select(DRAFT)
    const pageHolds = createCwaEditHolds(harness.$cwa as never)
    holds = pageHolds
    const wrapper = mount(TestEditor, { props: { iri: DRAFT, field: 'html', transport, saveDelay: 250 }, attachTo: document.body })
    mounted.push(wrapper)
    const editor = wrapper.get<HTMLElement>('[data-testid="test-editor"]')
    const element = editor.element as HTMLElement
    const refused = () => {
      const event = new InputEvent('beforeinput', { cancelable: true, inputType: 'insertText', data: 'x' })
      element.dispatchEvent(event)
      return event.defaultPrevented
    }
    async function type(html: string) {
      element.innerHTML = html
      element.dispatchEvent(new Event('input'))
      await flushPromises()
    }
    return { ...harness, holds: pageHolds, editor, element, refused, type }
  }

  test('the saver double hears pending as the editor is typed in, then saving and saved with the server\'s answer', async () => {
    vi.useFakeTimers()
    const { api, type } = page('saver')
    const answer = { '@id': DRAFT, '@type': 'HtmlContent', 'html': '<p>Typed</p>' }
    api.mockResolvedValue(answer)
    await type('<p>Typed</p>')
    const typed = savers[0]!.calls.map(([name]) => name)

    await vi.advanceTimersByTimeAsync(250)

    expect([typed, savers[0]!.calls, savers[0]!.target()]).toEqual([['pending'], [['pending'], ['saving'], ['saved', answer]], DRAFT])
  })

  test('an editor the server saves refuses typing while its own wrapper surrounds a publish or delete of its component, draft and live as one', async () => {
    const { $cwa, editor, refused } = page('saver')
    const events = ($cwa as { events: import('#cwa/events/cwa-events').CwaEvents }).events
    const held: unknown[] = []
    const during = async () => {
      await nextTick()
      held.push([editor.attributes('aria-readonly'), refused()])
    }

    await events.run({ name: 'publish', iri: LIVE, targetIri: DRAFT }, during)
    await events.run({ name: 'delete', iri: LIVE, targetIri: LIVE, recoverable: false }, during)
    await events.run({ name: 'publish', iri: OTHER, targetIri: OTHER }, during)
    await nextTick()

    expect([held, editor.attributes('aria-readonly'), refused()]).toEqual([[['true', true], ['true', true], [undefined, false]], undefined, false])
  })

  test('a conflict raised on the saver double holds the editor, and only its first answer runs', async () => {
    const { editor } = page('saver')
    const loadNew = vi.fn()
    const keepMine = vi.fn()
    const saver = savers[0]!
    saver.conflict({ user: { id: '/_/users/sam', name: 'Sam', isSelf: false }, value: '<p>Theirs</p>', keepMine, loadNew })
    await nextTick()
    const change = saver.remoteChange.value!
    const held = [change.name, change.value, editor.attributes('aria-readonly')]

    change.accept()
    await change.keep()
    await nextTick()

    expect([held, loadNew.mock.calls.length, keepMine.mock.calls.length, saver.remoteChange.value, editor.attributes('aria-readonly')]).toEqual([['Sam', '<p>Theirs</p>', 'true'], 1, 0, undefined, undefined])
  })

  test('the model double records what the editor writes and shows a value stored from outside', async () => {
    const { element, type } = page('model')
    const model = models[0]!
    const first = element.innerHTML
    await type('<p>Typed</p>')

    model.store('<p>Theirs</p>')
    await nextTick()

    expect([first, model.writes, element.innerHTML]).toEqual(['<p>Stored</p>', ['<p>Typed</p>'], '<p>Theirs</p>'])
  })

  test('an editor the server saves is not held by another window deleting the component, as its server holds the other windows (#858)', async () => {
    const { holds, refused } = page('saver')
    holds.hold(LIVE, 'beingDeleted')
    await nextTick()

    expect(refused()).toBe(false)
  })

  test('the model double is busy while its resource\'s edits are held, and read-only when set, which turns the editor off', async () => {
    const { holds, editor, refused } = page('model')
    const model = models[0]!
    const release = holds.hold(DRAFT, 'deleting')
    await nextTick()
    const held = [model.busy.value, refused()]
    release()
    model.setReadOnly(true)
    await nextTick()

    expect([held, model.busy.value, editor.attributes('contenteditable')]).toEqual([['deleting', true], false, 'false'])
  })
})
