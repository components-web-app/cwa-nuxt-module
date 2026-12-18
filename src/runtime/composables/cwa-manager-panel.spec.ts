// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { CwaServices } from '#cwa/cwa-services'
import type Cwa from '#cwa/cwa'
import { managerPanelOf } from '#cwa/admin/editing/manager-panel'
import { useCwaManagerPanel } from './cwa-manager-panel'

const state = vi.hoisted(() => ({ cwa: null as any }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => state.cwa }))

enableAutoUnmount(afterEach)

const currentStackItem = shallowRef<{ iri: string } | undefined>()

beforeEach(() => {
  currentStackItem.value = { iri: '/component/1' }
  state.cwa = { services: new CwaServices(), admin: { resourceStackManager: { currentStackItem } } }
})

const Contents = { render: () => h('p', 'Bold') }

function opener(shown: Ref<boolean>, title = 'Text') {
  return mount(defineComponent({
    setup() {
      useCwaManagerPanel(shown, { title, component: Contents })
      return () => null
    },
  }))
}

const shownTitle = () => managerPanelOf(state.cwa as Cwa).value?.title()

describe('useCwaManagerPanel, whose ref is all a component needs to show its own controls in the manager bar', () => {
  test('the panel shows while the ref is true, however often it is turned on and off', () => {
    const shown = ref(false)
    opener(shown)
    expect(shownTitle()).toBeUndefined()

    for (const on of [true, false, true, false]) {
      shown.value = on
      expect(shownTitle()).toBe(on ? 'Text' : undefined)
    }
  })

  test('a ref that is already true shows the panel at once', () => {
    opener(ref(true))

    expect(shownTitle()).toBe('Text')
  })

  test('the newest panel wins and the one it replaces is told so, even when both are asked for in one tick', () => {
    const first = ref(false)
    const second = ref(false)
    opener(first, 'First')
    opener(second, 'Second')

    second.value = true
    first.value = true

    expect(shownTitle()).toBe('First')
    expect([first.value, second.value]).toEqual([true, false])
  })

  test('a replaced panel being turned off again never closes the one that replaced it', () => {
    const first = ref(true)
    const second = ref(false)
    opener(first, 'First')
    opener(second, 'Second')
    second.value = true

    first.value = false

    expect(shownTitle()).toBe('Second')
  })

  test('closes when the component that opened it unmounts, and its ref says so', () => {
    const shown = ref(true)
    const wrapper = opener(shown)

    wrapper.unmount()

    expect(shownTitle()).toBeUndefined()
    expect(shown.value).toBe(false)
  })

  test('with nothing selected there is no bar to cover, so the ref goes back to false, and it works once something is selected', async () => {
    currentStackItem.value = undefined
    const shown = ref(true)
    opener(shown)
    expect(shown.value).toBe(false)

    shown.value = true
    await nextTick()
    expect(shown.value).toBe(false)
    expect(shownTitle()).toBeUndefined()

    currentStackItem.value = { iri: '/component/1' }
    shown.value = true
    expect(shownTitle()).toBe('Text')
  })

  test('renders nothing on the server', async () => {
    currentStackItem.value = undefined
    const html = await renderToString(createSSRApp(defineComponent({
      setup() {
        useCwaManagerPanel(ref(true), { title: 'Text', component: Contents })
        return () => h('p', 'Site')
      },
    })))

    expect(html).toBe('<p>Site</p>')
  })
})
