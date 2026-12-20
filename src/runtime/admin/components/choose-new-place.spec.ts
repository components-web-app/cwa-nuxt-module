// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, reactive } from 'vue'
import { chooseNewPlace } from './choose-new-place'
import { useCloneMode } from '../clone/clone-mode'
import { rememberSitePath } from '../header/top-bar'
import { CwaServices } from '#cwa/cwa-services'
import type Cwa from '#cwa/cwa'

const COMPONENT = '/component/texts/1'
const POSITION = '/_/component_positions/1'
const entry = { position: POSITION, component: COMPONENT, renderedOn: [{ iri: '/_/pages/0', title: 'Draft', routePath: null }, { iri: '/_/pages/1', title: 'About', routePath: '/about' }] }

const cwas: Cwa[] = []

function build(found = true) {
  const admin = reactive({ isEditing: false, toggleEdit: vi.fn((editing: boolean) => {
    admin.isEditing = editing
  }) })
  const $cwa = {
    admin,
    auth: reactive({ user: {} }),
    services: new CwaServices(),
    fetchResource: vi.fn(async () => undefined),
    resources: { getResource: () => computed(() => found ? { data: {} } : undefined) },
  } as unknown as Cwa
  cwas.push($cwa)
  const push = vi.fn(async () => {})
  return { $cwa, push, choose: (over = {}) => chooseNewPlace($cwa, { push } as never, { ...entry, ...over } as never, 'Text') }
}

describe('choosing a new place for something in Trash', () => {
  afterEach(() => {
    cwas.splice(0).forEach($cwa => useCloneMode($cwa).end())
    document.body.innerHTML = ''
  })

  test('opens the page it came from in edit mode, moving it out of Trash, with Cancel ready', async () => {
    document.body.innerHTML = '<button data-testid="clone-mode-cancel"></button>'
    const { $cwa, push, choose } = build()
    expect(await choose()).toBe(true)
    expect($cwa.fetchResource).toHaveBeenCalledWith({ path: COMPONENT, shallowFetch: true })
    expect(push).toHaveBeenCalledWith('/about')
    expect($cwa.admin.isEditing).toBe(true)
    expect(useCloneMode($cwa).source.value).toEqual({ iri: COMPONENT, name: 'Text', move: { positionIri: POSITION, fromLayout: false, from: { componentPosition: POSITION } } })
    await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('button')))
  })

  test('with no page to go back to, opens the last site page that loaded', async () => {
    const { $cwa, push, choose } = build()
    rememberSitePath($cwa, '/last')
    await choose({ renderedOn: [] })
    expect(push).toHaveBeenCalledWith('/last')
  })

  test('a component that can\'t be loaded starts nothing, since where it may go is decided from it', async () => {
    const { $cwa, push, choose } = build(false)
    expect(await choose()).toBe(false)
    expect(push).not.toHaveBeenCalled()
    expect($cwa.admin.toggleEdit).not.toHaveBeenCalled()
    expect(useCloneMode($cwa).source.value).toBeUndefined()
  })
})
