// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, h, reactive, ref } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import LinkInput from './LinkInput.vue'
import { announceKey, managerTabKey, tabMetaOnlyKey } from '../core/ui/field-keys'

const store = vi.hoisted(() => ({ entry: undefined as any }))
const mockUpdateResource = vi.hoisted(() => vi.fn())

vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => ({
    resources: {
      getResource: (iri: string) => computed(() => iri === '/component/links/1' ? store.entry : undefined),
      findPublishedComponentIri: () => computed(() => undefined),
    },
    resourcesManager: {
      isBusy: () => false,
      getWaitForRequestPromise: vi.fn().mockResolvedValue(undefined),
      updateResource: mockUpdateResource,
      registerPendingUpdate: vi.fn(() => () => {}),
    },
    fetchResource: vi.fn(async () => ({ '@id': '/_/routes/a', 'path': '/showrooms' })),
  }),
}))
vi.mock('#cwa/resources/model-editors', () => ({ registerModelEditor: vi.fn(() => () => {}), typedLocalValue: () => undefined, editedIri: (_: unknown, iri: string) => iri, labelModelField: vi.fn(), modelFieldLabel: vi.fn() }))
vi.mock('#cwa/resources/realtime-view', () => ({ realtimeView: () => ({ view: { value: undefined }, load: vi.fn().mockResolvedValue(undefined) }) }))
vi.mock('#cwa/composables/cwa-resource-endpoint', () => ({ useCwaResourceEndpoint: () => ({ endpoint: { value: '/component/links/1' } }) }))
vi.mock('#cwa/resources/field-state-writer', async () => {
  const { invalid } = await vi.importActual<typeof import('#cwa/admin/saving/field-states')>('#cwa/admin/saving/field-states')
  const owner = {
    resources: { getResource: () => ({ value: store.entry }) },
    resourcesManager: { isBusy: () => false, setFieldState: (_iri: string, field: string, state: unknown) => {
      store.entry.fieldStates = { ...store.entry.fieldStates, [field]: state }
    } },
  }
  return { writeFieldStates: (write: (states: any) => void) => write({
    invalid: (_owner: unknown, iri: string, field: string, message: string | undefined) => invalid(owner as never, iri, field, message),
    edited: () => {},
    unqueued: () => {},
    skipped: () => {},
    cleared: () => {},
    held: () => {},
    started: (_owner: unknown, _iri: string, fields: string[]) => fields.forEach((field) => {
      store.entry.fieldStates = { ...store.entry.fieldStates, [field]: { status: 'saving', waiting: false, slow: false } }
    }),
    settled: (_owner: unknown, _iri: string, fields: string[]) => fields.forEach((field) => {
      store.entry.fieldStates = { ...store.entry.fieldStates, [field]: { status: 'saved', waiting: false, slow: false, savedAt: Date.now() } }
    }),
  }) }
})

enableAutoUnmount(afterEach)

const announce = vi.fn()

async function mountLink(data: Record<string, unknown>, metaOnly = false) {
  store.entry = reactive({ data: { '@id': '/component/links/1', ...data }, apiState: {}, fieldStates: {} })
  const fields: string[] = []
  const wrapper = mount({ render: () => h(LinkInput) }, {
    global: { provide: { [managerTabKey as symbol]: { iri: ref('/component/links/1'), register: (field: string) => fields.push(field) }, [tabMetaOnlyKey]: metaOnly, [announceKey as symbol]: announce } },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, fields }
}

function segment(wrapper: Awaited<ReturnType<typeof mountLink>>['wrapper'], label: string) {
  return wrapper.findAll('[data-testid="segmented"] button').find(button => button.text() === label)!
}

describe('CwaUiLinkInput and CwaUiEitherOr (#460)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    announce.mockClear()
    mockUpdateResource.mockReset()
    mockUpdateResource.mockImplementation(async (event: any) => {
      const done = Promise.resolve({ resource: store.entry.data })
      event.onRequest?.('/component/links/1', done)
      Object.assign(store.entry.data, event.data)
      return store.entry.data
    })
  })

  test('shows the option that holds a value, and switching shows the other without saving', async () => {
    const { wrapper } = await mountLink({ route: null, rawPath: '/about' })

    expect(segment(wrapper, 'URL').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('input[type="url"]').exists()).toBe(true)

    await segment(wrapper, 'Page').trigger('click')
    expect(wrapper.find('input[type="url"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="search-input"]').exists()).toBe(true)
    expect(mockUpdateResource).not.toHaveBeenCalled()
  })

  test('a valid URL saves 250ms after typing stops, with no blur, and clears the page in the same request', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountLink({ route: '/_/routes/a', rawPath: null })
    await segment(wrapper, 'URL').trigger('click')
    const input = wrapper.get('input[type="url"]')
    await input.setValue('/about')
    vi.advanceTimersByTime(250)
    await flushPromises()

    expect(mockUpdateResource).toHaveBeenCalledTimes(1)
    expect(mockUpdateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { rawPath: '/about', route: null } }))
    vi.useRealTimers()
  })

  test('an invalid URL waits silently and shows why only on blur', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountLink({ route: null, rawPath: null })
    await segment(wrapper, 'URL').trigger('click')
    const input = wrapper.get('input[type="url"]')
    await input.setValue('about us')
    vi.advanceTimersByTime(1000)
    await flushPromises()

    expect(mockUpdateResource).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="input-invalid"]').exists()).toBe(false)

    await input.trigger('focusout')
    await flushPromises()
    expect(store.entry.fieldStates.rawPath.error).toStrictEqual({ kind: 'invalid', message: 'Use a page address starting /, a full address starting https://, #section, mailto: or tel:, or choose a page' })
    expect(wrapper.get('[data-cwa-field="rawPath"] [data-testid="field-status-line"]').attributes('data-line')).toBe('error')
    expect(input.attributes('placeholder')).toBe('https://…')
    expect(input.attributes('aria-invalid')).toBe('true')
    vi.useRealTimers()
  })

  test('the URL\'s error goes while it is being edited again, and a valid URL then saves with no error', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountLink({ route: null, rawPath: null })
    await segment(wrapper, 'URL').trigger('click')
    const input = wrapper.get('input[type="url"]')
    await input.setValue('about us')
    await input.trigger('focusout')
    await flushPromises()
    expect(store.entry.fieldStates.rawPath?.status).toBe('error')

    await input.trigger('focusin')
    await flushPromises()
    expect(store.entry.fieldStates.rawPath).toBeUndefined()

    await input.setValue('/about')
    await input.trigger('keydown', { key: 'Enter' })
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(mockUpdateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { rawPath: '/about' } }))
    expect(store.entry.fieldStates.rawPath.status).toBe('saved')
    vi.useRealTimers()
  })

  test('the URL\'s error is dropped when the bar closes, as the value typed goes with it', async () => {
    const { wrapper } = await mountLink({ route: null, rawPath: 'about us' })
    await wrapper.get('input[type="url"]').trigger('focusout')
    await flushPromises()
    expect(store.entry.fieldStates.rawPath?.status).toBe('error')

    wrapper.unmount()
    await flushPromises()

    expect(store.entry.fieldStates.rawPath).toBeUndefined()
  })

  test('after the save that cleared the page, the URL keeps a saved line with Undo, which puts the page back in one save', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountLink({ route: '/_/routes/a', rawPath: null })
    await segment(wrapper, 'URL').trigger('click')
    await wrapper.get('input[type="url"]').setValue('/about')
    vi.advanceTimersByTime(250)
    await flushPromises()
    vi.useRealTimers()

    expect(wrapper.get('[data-cwa-field="rawPath"] [data-testid="field-status-line"]').attributes('data-line')).toBe('undo')
    await wrapper.get('input[type="url"]').trigger('focusin')
    await flushPromises()
    const popover = document.querySelector<HTMLElement>('[data-testid="field-status-popover"]')!
    expect(popover.textContent).toContain('This save also cleared Page.')
    mockUpdateResource.mockClear()

    popover.querySelector<HTMLElement>('[data-testid="field-status-undo"]')!.click()
    await flushPromises()

    expect(mockUpdateResource).toHaveBeenCalledTimes(1)
    expect(mockUpdateResource).toHaveBeenCalledWith(expect.objectContaining({ data: { route: '/_/routes/a', rawPath: null } }))
    expect(segment(wrapper, 'Page').attributes('aria-pressed')).toBe('true')
  })

  test('the URL\'s error is announced once through the bar each time it shows, on blur or Enter, and never while typing', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountLink({ route: null, rawPath: null })
    await segment(wrapper, 'URL').trigger('click')
    const input = wrapper.get('input[type="url"]')
    await input.setValue('about us')
    vi.advanceTimersByTime(1000)
    await flushPromises()
    expect(announce).not.toHaveBeenCalled()

    await input.trigger('focusout')
    await input.trigger('focusout')
    await flushPromises()
    expect(announce).toHaveBeenCalledTimes(1)
    expect(announce).toHaveBeenCalledWith('Link URL: Use a page address starting /, a full address starting https://, #section, mailto: or tel:, or choose a page')

    await input.trigger('focusin')
    await input.setValue('about us too')
    await flushPromises()
    expect(announce).toHaveBeenCalledTimes(1)
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(announce).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  test('the either/or is a group named by its label', async () => {
    const { wrapper } = await mountLink({ route: null, rawPath: null })
    const group = wrapper.get('[data-testid="either-or"]')

    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-label')).toBe('Link')
  })

  test('has no axe violations with the URL\'s error showing', async () => {
    const { wrapper } = await mountLink({ route: null, rawPath: 'about us' })
    await wrapper.get('input[type="url"]').trigger('focusout')
    await flushPromises()
    expect(store.entry.fieldStates.rawPath?.status).toBe('error')

    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  test('old data holding both says so', async () => {
    const { wrapper } = await mountLink({ route: '/_/routes/a', rawPath: '/about' })

    expect(wrapper.get('[data-testid="either-or-both"]').text()).toBe('Both are set. Saving one clears the other.')
  })

  test('an off-site URL is marked', async () => {
    const { wrapper } = await mountLink({ route: null, rawPath: 'https://example.com' })

    expect(wrapper.find('[data-testid="link-off-site"]').exists()).toBe(true)
  })

  test('the metadata render registers both fields and creates no models', async () => {
    const { fields } = await mountLink({ route: null, rawPath: null }, true)

    expect(fields.sort()).toEqual(['rawPath', 'route'])
    expect(mockUpdateResource).not.toHaveBeenCalled()
  })

  test('has no axe violations', async () => {
    const { wrapper } = await mountLink({ route: null, rawPath: '/about' })

    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })
})
