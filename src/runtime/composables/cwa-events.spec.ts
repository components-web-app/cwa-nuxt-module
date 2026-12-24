// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import { useCwaEvents } from '#cwa/composables/cwa-events'

const bus = vi.hoisted(() => ({ events: undefined as unknown }))
vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ events: bus.events }) }))

describe('useCwaEvents', () => {
  test('a component\'s listeners and wrappers are removed when it unmounts', async () => {
    const events = new CwaEvents(CWA_EVENTS)
    bus.events = events
    const signedOut = vi.fn()
    const wrapper = vi.fn((_action, next) => next())
    const wrapper2 = mount(defineComponent({
      setup() {
        const { on, wrap } = useCwaEvents()
        on('cwa:auth:signed-out', signedOut)
        wrap('publish', wrapper)
        return () => h('div')
      },
    }))
    events.tell('cwa:auth:signed-out', undefined)
    await events.run({ name: 'publish', iri: '/a', targetIri: '/a' }, async () => undefined)
    expect(signedOut).toHaveBeenCalledTimes(1)
    expect(wrapper).toHaveBeenCalledTimes(1)

    wrapper2.unmount()
    events.tell('cwa:auth:signed-out', undefined)
    await events.run({ name: 'publish', iri: '/a', targetIri: '/a' }, async () => undefined)
    expect(signedOut).toHaveBeenCalledTimes(1)
    expect(wrapper).toHaveBeenCalledTimes(1)
  })
})
