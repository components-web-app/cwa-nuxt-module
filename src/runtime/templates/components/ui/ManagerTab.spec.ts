// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, provide, ref } from 'vue'
import { tabFieldsKey, tabMetaOnlyKey } from '../core/ui/field-keys'
import { axe } from '../../../../../test/utils/axe'
import { onPhone } from '../../../../../test/utils/sheet-media'
import ManagerTab from './ManagerTab.vue'
import Input from './Input.vue'

const useCwaResourceModel = vi.fn((_iri: unknown, _field: string) => ({ model: ref('Hello'), remoteChange: ref(undefined) }))

vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ admin: { resourceStackManager: { currentIri: ref('/component/c1') } } }) }))
vi.mock('#cwa/composables/cwa-resource-model', () => ({ useCwaResourceModel: (iri: unknown, field: string) => useCwaResourceModel(iri, field) }))

enableAutoUnmount(afterEach)

function tabWith(metaOnly: boolean, fields: string[]) {
  return defineComponent({
    setup() {
      provide(tabFieldsKey, fields)
      metaOnly && provide(tabMetaOnlyKey, true)
      return () => h(ManagerTab, () => [h(Input, { label: 'Title', field: 'title' })])
    },
  })
}

describe('CwaUiManagerTab (#459)', () => {
  test('an editor\'s presence flag goes into the tab\'s own layer, outside the row that scrolls and clips, and the layer takes no clicks (#476 review 1)', async () => {
    const model = { model: ref('Kitchens'), remoteChange: ref(undefined), focusedBy: ref([{ user: { id: '/_/users/mia', name: 'Mia' }, name: 'Mia', colour: '#d946ef', isSelf: false, clientIds: ['tab-mia'] }]) }
    const wrapper = mount(defineComponent({ setup: () => () => h(ManagerTab, () => [h(Input, { label: 'Title', model })]) }))
    await nextTick()

    const layer = wrapper.get('[data-testid="manager-tab"] > [data-testid="presence-layer"]')
    expect(layer.classes()).toEqual(expect.arrayContaining(['cwa:absolute', 'cwa:inset-0', 'cwa:pointer-events-none']))
    expect(layer.get('[data-testid="field-presence-flag"]').text()).toBe('Mia')
    expect(wrapper.find('[role="region"], .cwa\\:overflow-x-auto').find('[data-testid="field-presence-flag"]').exists()).toBe(false)
  })

  afterEach(() => {
    useCwaResourceModel.mockClear()
  })

  test('the scrolling row is the containing block of the fields\' positioned parts (status lines, screen-reader text), so it clips them and the tab never widens the page (#461)', () => {
    const wrapper = mount(defineComponent({ setup: () => () => h(ManagerTab, () => [h(Input, { label: 'Title', modelValue: 'Kitchens' })]) }))

    const row = wrapper.get('[data-testid="manager-tab"] > .cwa\\:overflow-x-auto')
    expect(row.classes()).toContain('cwa:relative')
    expect(row.find('.cwa\\:sr-only, .cwa\\:status-line').exists()).toBe(true)
  })

  test('a field="…" control in the tab binds to the selected resource\'s field and is listed in the tab\'s fields', () => {
    const fields: string[] = []
    const wrapper = mount(tabWith(false, fields))

    expect(useCwaResourceModel).toHaveBeenCalledTimes(1)
    expect((useCwaResourceModel.mock.calls[0]![0] as { value: string }).value).toBe('/component/c1')
    expect(useCwaResourceModel.mock.calls[0]![1]).toBe('title')
    expect(wrapper.get('input').element.value).toBe('Hello')
    expect(wrapper.get('[data-cwa-field="title"]').exists()).toBe(true)
    expect(fields).toEqual(['title'])
  })

  test('rendered only for its metadata, the tab lists its fields but creates no model and no row', () => {
    const fields: string[] = []
    const wrapper = mount(tabWith(true, fields))

    expect(useCwaResourceModel).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(false)
    expect(fields).toEqual(['title'])
  })

  test('a row whose contents change, such as a panel\'s Link view taking the place of its buttons, shows its arrows for what is in it now', async () => {
    const wide = ref(false)
    const wrapper = mount(defineComponent({ setup: () => () => h(ManagerTab, () => [h('span', { class: { wide: wide.value } }, 'x')]) }))
    const row = wrapper.get('[data-testid="manager-tab"] > div').element
    Object.defineProperty(row, 'clientWidth', { value: 300 })
    Object.defineProperty(row, 'scrollWidth', { get: () => wide.value ? 900 : 300 })
    expect(wrapper.find('[data-testid="scroll-end"]').exists()).toBe(false)

    for (const now of [true, false]) {
      wide.value = now
      await nextTick()
      await nextTick()
      expect(wrapper.find('[data-testid="scroll-end"]').exists()).toBe(now)
    }
  })

  test('a row that does not overflow is not a tab stop; one that does is a named, focusable region with fades', async () => {
    const wrapper = mount(ManagerTab, { slots: { default: () => h('span', 'x') } })
    const row = wrapper.get('[data-testid="manager-tab"] > div')
    expect(row.attributes('tabindex')).toBeUndefined()
    expect(row.attributes('role')).toBeUndefined()

    Object.defineProperty(row.element, 'scrollWidth', { value: 900 })
    Object.defineProperty(row.element, 'clientWidth', { value: 300 })
    await (wrapper.vm as unknown as { measure: () => void }).measure()
    await wrapper.vm.$nextTick()

    expect(row.attributes('tabindex')).toBe('0')
    expect(row.attributes('role')).toBe('region')
    expect(row.attributes('aria-label')).toBe('Fields')
    expect(wrapper.get('[data-testid="manager-tab"]').attributes('data-overflow-end')).toBe('true')
    expect(wrapper.get('[data-testid="manager-tab"]').attributes('data-overflow-start')).toBeUndefined()
  })

  describe('a row with more to scroll to (#659)', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    async function overflowing(scrollLeft: number) {
      const wrapper = mount(ManagerTab, { slots: { default: () => h('span', 'x') }, attachTo: document.body })
      const row = wrapper.get('[data-testid="manager-tab"] > div').element as HTMLElement
      Object.defineProperty(row, 'scrollWidth', { value: 900 })
      Object.defineProperty(row, 'clientWidth', { value: 300 })
      row.scrollLeft = scrollLeft
      const scrollBy = vi.fn()
      row.scrollBy = scrollBy as unknown as HTMLElement['scrollBy']
      row.dispatchEvent(new Event('scroll'))
      await nextTick()
      return { wrapper, scrollBy }
    }

    test('shows an arrow only on a side that has more to scroll to', async () => {
      const atStart = await overflowing(0)
      expect(atStart.wrapper.find('[data-testid="scroll-start"]').exists()).toBe(false)
      expect(atStart.wrapper.find('[data-testid="scroll-end"]').exists()).toBe(true)

      const between = await overflowing(300)
      expect(between.wrapper.find('[data-testid="scroll-start"]').exists()).toBe(true)
      expect(between.wrapper.find('[data-testid="scroll-end"]').exists()).toBe(true)
      expect(between.wrapper.get('[data-testid="manager-tab"]').attributes('data-overflow-start')).toBe('true')

      const atEnd = await overflowing(600)
      expect(atEnd.wrapper.find('[data-testid="scroll-start"]').exists()).toBe(true)
      expect(atEnd.wrapper.find('[data-testid="scroll-end"]').exists()).toBe(false)
    })

    test('an arrow scrolls the row most of its width towards its side, smoothly, and keeps the focus where it was', async () => {
      const { wrapper, scrollBy } = await overflowing(300)

      const end = wrapper.get('[data-testid="scroll-end"]')
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      end.element.dispatchEvent(press)
      await end.trigger('click')
      await wrapper.get('[data-testid="scroll-start"]').trigger('click')

      expect(press.defaultPrevented).toBe(true)
      expect(scrollBy.mock.calls).toEqual([[{ left: 240, behavior: 'smooth' }], [{ left: -240, behavior: 'smooth' }]])
    })

    test('under reduced motion an arrow jumps instead of gliding', async () => {
      onPhone(false, { reducedMotion: true })
      const { wrapper, scrollBy } = await overflowing(0)

      await wrapper.get('[data-testid="scroll-end"]').trigger('click')

      expect(scrollBy).toHaveBeenCalledWith({ left: 240, behavior: 'auto' })
    })

    describe('a field that takes the focus while part of it is out of view, which Safari leaves there, as Firefox does a text field', () => {
      function rowWithField(left: number, right: number) {
        const wrapper = mount(ManagerTab, { slots: { default: () => h('input') }, attachTo: document.body })
        const row = wrapper.get('[data-testid="manager-tab"] > div').element as HTMLElement
        const field = wrapper.get('input').element
        row.style.overflowX = 'auto'
        row.style.scrollPaddingLeft = row.style.scrollPaddingRight = '40px'
        Object.defineProperty(row, 'scrollWidth', { value: 900 })
        Object.defineProperty(row, 'clientWidth', { value: 300 })
        row.getBoundingClientRect = () => new DOMRect(10, 0, 300, 50)
        field.getBoundingClientRect = () => new DOMRect(left, 0, right - left, 40)
        const scrollBy = vi.fn()
        row.scrollBy = scrollBy as unknown as HTMLElement['scrollBy']
        return { field, scrollBy }
      }

      test.each([
        ['past the end', 250, 330, 60],
        ['before the start', 20, 120, -30],
        ['in view', 60, 200, undefined],
      ])('%s: the row moves just enough to show it clear of the fade', (_, left, right, by) => {
        const { field, scrollBy } = rowWithField(left, right)

        field.focus()

        expect(scrollBy.mock.calls).toEqual(by === undefined ? [] : [[{ left: by, behavior: 'instant' }]])
      })

      test.each([
        ['a key', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))],
        ['a press outside the row, as on a control that shows the field', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
      ])('a press on it moves nothing, or its click would land elsewhere, even when the focus comes after the finger has lifted, and after %s its focus shows it again', (_, next) => {
        const { field, scrollBy } = rowWithField(250, 330)

        field.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        field.dispatchEvent(new Event('pointerup', { bubbles: true }))
        field.focus()
        expect(scrollBy).not.toHaveBeenCalled()

        field.blur()
        next()
        field.focus()
        expect(scrollBy).toHaveBeenCalledOnce()
      })
    })

    test('the arrows are pointer-only: never a tab stop and hidden from assistive technology, since the row itself is a focusable region the keys scroll; axe passes', async () => {
      const { wrapper } = await overflowing(300)
      const arrows = wrapper.findAll('[data-testid^="scroll-"]')

      expect(arrows).toHaveLength(2)
      expect(arrows.map(arrow => [arrow.attributes('tabindex'), arrow.attributes('aria-hidden')])).toEqual([['-1', 'true'], ['-1', 'true']])
      expect(wrapper.get('[data-testid="manager-tab"] > div').attributes('tabindex')).toBe('0')
      expect(await axe(wrapper.element as HTMLElement, { rules: { region: { enabled: false } } })).toHaveNoViolations()
    })
  })
})
