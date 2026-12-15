// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, effectScope, nextTick, ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { warmInlineEditors } from './warm-inline-editors'
import { CwaServices } from '#cwa/cwa-services'

function makeCwa(canEdit: boolean) {
  const edit = ref(canEdit)
  return { $cwa: { auth: { canEdit: computed(() => edit.value) }, services: new CwaServices() } as unknown as Cwa, edit }
}

describe('loading the inline editor before Edit is pressed (#713)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('for someone who can edit, the inline editor\'s code is loaded once the browser is idle, and only once for the app however often the header mounts', async () => {
    vi.useFakeTimers()
    const load = vi.fn(async () => ({}))
    const { $cwa } = makeCwa(true)

    const scope = effectScope()
    scope.run(() => warmInlineEditors($cwa, load))
    expect(load).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(load).toHaveBeenCalledOnce()

    scope.stop()
    effectScope().run(() => warmInlineEditors($cwa, load))
    await vi.runAllTimersAsync()
    expect(load).toHaveBeenCalledOnce()
  })

  test('it waits for the browser to be idle when it can say so', async () => {
    let idle: (() => void) | undefined
    vi.stubGlobal('requestIdleCallback', vi.fn((callback: () => void) => {
      idle = callback
      return 1
    }))
    const load = vi.fn(async () => ({}))
    const { $cwa } = makeCwa(true)

    effectScope().run(() => warmInlineEditors($cwa, load))
    await nextTick()
    expect(load).not.toHaveBeenCalled()

    idle!()
    expect(load).toHaveBeenCalledOnce()
  })

  test('someone who cannot edit never loads it, until they can', async () => {
    vi.useFakeTimers()
    const load = vi.fn(async () => ({}))
    const { $cwa, edit } = makeCwa(false)

    effectScope().run(() => warmInlineEditors($cwa, load))
    await vi.runAllTimersAsync()
    expect(load).not.toHaveBeenCalled()

    edit.value = true
    await nextTick()
    await vi.runAllTimersAsync()
    expect(load).toHaveBeenCalledOnce()
  })

  test('a failed load is left for the page to retry when it needs the editor, and is never reported', async () => {
    vi.useFakeTimers()
    const handled = vi.fn()
    const load = vi.fn(() => ({ catch: handled }) as unknown as Promise<unknown>)
    const { $cwa } = makeCwa(true)

    effectScope().run(() => warmInlineEditors($cwa, load))
    await vi.runAllTimersAsync()

    expect(load).toHaveBeenCalledOnce()
    expect(handled).toHaveBeenCalledOnce()
  })

  test('by default it loads the editor CwaUiInlineText shows, so entering edit mode swaps the text for it in one render', async () => {
    vi.useFakeTimers()
    vi.resetModules()
    vi.doMock('#cwa/templates/components/core/ui/InlineEdit.vue', () => ({ default: { name: 'InlineEditStub' } }))
    const { warmInlineEditors: warm } = await import('./warm-inline-editors')
    const { inlineEditor } = await import('#cwa/templates/components/core/ui/inline-editor-loader')
    const { $cwa } = makeCwa(true)

    effectScope().run(() => warm($cwa))
    expect(inlineEditor().value).toBeUndefined()
    await vi.runAllTimersAsync()
    await vi.dynamicImportSettled()

    expect(inlineEditor().value).toMatchObject({ name: 'InlineEditStub' })
    vi.doUnmock('#cwa/templates/components/core/ui/InlineEdit.vue')
  })
})
