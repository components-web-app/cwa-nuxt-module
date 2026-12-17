// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import type Cwa from '#cwa/cwa'
import { useFieldPresence } from '#cwa/composables/internal/field-presence'

const SAM = { user: { id: '/users/sam', name: 'Sam' }, colour: '#c084fc' }

const realtime = vi.hoisted(() => ({ view: undefined as any, load: vi.fn() }))
vi.mock('#cwa/resources/realtime-view', () => ({ realtimeView: () => realtime }))

function presenceView() {
  return { focus: vi.fn(), blur: vi.fn(), focusedBy: vi.fn((on: string, field: string) => on === '/a' && field === 'meta' ? [SAM] : []) }
}

const settled = () => new Promise(resolve => setTimeout(resolve))
const $cwa = {} as Cwa

afterEach(() => {
  document.body.innerHTML = ''
})

describe('useFieldPresence', () => {
  test('reports focus on its IRI and the field it is given, as its own owner, and blur clears that owner', async () => {
    const view = presenceView()
    realtime.view = shallowRef()
    realtime.load.mockResolvedValue(view)
    const field = ref('meta')
    const { focus, blur } = useFieldPresence($cwa, ref('/a'), () => field.value, 'input_1')

    focus()
    await settled()
    const [owner, iri, focused] = view.focus.mock.calls[0]!
    expect([iri, focused]).toStrictEqual(['/a', 'meta'])
    expect(typeof owner).toBe('symbol')

    blur()
    await settled()
    expect(view.blur).toHaveBeenCalledExactlyOnceWith(owner)
  })

  test('focusedBy lists the peers of its IRI and field once the view has loaded', () => {
    realtime.view = shallowRef()
    const iri = ref<string | undefined>('/a')
    const { focusedBy } = useFieldPresence($cwa, iri, () => 'meta', 'input_1')

    expect(focusedBy.value).toStrictEqual([])
    realtime.view.value = presenceView()
    expect(focusedBy.value).toStrictEqual([SAM])
    iri.value = undefined
    expect(focusedBy.value).toStrictEqual([])
  })

  test('a pointerdown in the root reports focus and the next pointerdown outside blurs, and blur stops watching', async () => {
    const view = presenceView()
    realtime.view = shallowRef()
    realtime.load.mockResolvedValue(view)
    const root = document.createElement('div')
    const outside = document.createElement('button')
    document.body.append(root, outside)
    const { focusListeners } = useFieldPresence($cwa, ref('/a'), () => 'title', 'input_1')
    root.addEventListener('pointerdown', focusListeners.onPointerdown)

    root.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await settled()
    expect(view.focus).toHaveBeenCalledOnce()

    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await settled()
    expect(view.blur).toHaveBeenCalledOnce()
  })
})
