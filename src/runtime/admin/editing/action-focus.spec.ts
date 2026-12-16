// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { ACTION_FOCUS_TIMEOUT_MS, componentElement, focusComponent, focusWhenReady } from './action-focus'
import { registerInstance, unregisterInstance } from './manageable-instances'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

function makeCwa(publishable: Record<string, string[]> = {}) {
  return { resources: { findAllPublishableIris: (iri: string) => publishable[iri] ?? [] }, services: new CwaServices() } as unknown as Cwa
}

function element(tag = 'div', focusable = true) {
  const created = document.createElement(tag)
  focusable && created.setAttribute('tabindex', '0')
  document.body.append(created)
  return created
}

async function frames(count = 3) {
  for (let i = 0; i < count; i++) {
    await flushPromises()
    vi.advanceTimersByTime(20)
  }
}

describe('action focus', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  test('focuses what the action left behind once it appears, while focus is on <body>', async () => {
    vi.useFakeTimers()
    const shown: { target?: HTMLElement } = {}
    focusWhenReady(() => shown.target)
    await frames()
    expect(document.activeElement).toBe(document.body)

    shown.target = element('button', false)
    await frames()

    expect(document.activeElement).toBe(shown.target)
  })

  test('moves focus out of the element that is leaving, as the bar does while it slides away', async () => {
    vi.useFakeTimers()
    const leaving = element('div', false)
    const button = document.createElement('button')
    leaving.append(button)
    button.focus()
    const target = element('button', false)

    focusWhenReady(() => target, [leaving])
    await frames()

    expect(document.activeElement).toBe(target)
  })

  test('leaves focus alone once the user has put it somewhere else', async () => {
    vi.useFakeTimers()
    const shown: { target?: HTMLElement } = {}
    focusWhenReady(() => shown.target)
    const elsewhere = element('button', false)
    elsewhere.focus()
    shown.target = element('button', false)
    await frames()

    expect(document.activeElement).toBe(elsewhere)
  })

  test('gives up when nothing appears in time', async () => {
    vi.useFakeTimers()
    const shown: { target?: HTMLElement } = {}
    focusWhenReady(() => shown.target)
    await flushPromises()
    vi.advanceTimersByTime(ACTION_FOCUS_TIMEOUT_MS + 50)
    await flushPromises()

    shown.target = element('button', false)
    await frames()

    expect(document.activeElement).toBe(document.body)
  })

  test('a component\'s element is the focusable one on screen, found under its draft or published IRI', () => {
    const $cwa = makeCwa({ '/component/live': ['/component/draft'] })
    const gone = element()
    gone.remove()
    const plain = element('div', false)
    const focusable = element()
    const elements = ref([gone, plain, focusable])
    registerInstance($cwa, '/component/draft', elements)

    expect(componentElement($cwa, '/component/live')).toBe(focusable)
    unregisterInstance($cwa, '/component/draft', elements)
    expect(componentElement($cwa, '/component/live')).toBeUndefined()
  })

  test('focusComponent waits for the component to register its elements', async () => {
    vi.useFakeTimers()
    const $cwa = makeCwa()
    focusComponent($cwa, '/component/new')
    await frames()
    const focusable = element()
    registerInstance($cwa, '/component/new', ref([focusable]))
    await frames()

    expect(document.activeElement).toBe(focusable)
  })
})
