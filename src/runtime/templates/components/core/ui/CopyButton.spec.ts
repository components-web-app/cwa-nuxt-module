// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { announceKey } from './field-keys'
import CopyButton from './CopyButton.vue'
import CwaUiButton from '../../ui/Button.vue'
import CopyGlyph from './CopyGlyph.vue'
import { COPY_FEEDBACK_TIME } from './copy-feedback'

enableAutoUnmount(afterEach)

function mountCopy(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  const announce = vi.fn()
  const wrapper = mount(CopyButton, {
    props: { text: '/component/abc', label: 'Copy ID', copied: 'ID copied', failed: 'The ID couldn\'t be copied' },
    global: { provide: { [announceKey as symbol]: announce } },
  })
  return { wrapper, announce }
}

describe('CopyButton (#461)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('is the kit\'s icon-only small ghost button with the copy glyph, named by its label', () => {
    const { wrapper } = mountCopy(vi.fn())
    const button = wrapper.getComponent(CwaUiButton)
    expect(button.props()).toMatchObject({ variant: 'ghost', size: 'sm', iconOnly: true, icon: CopyGlyph, label: 'Copy ID' })
    expect(wrapper.get('button').attributes('aria-label')).toBe('Copy ID')
  })

  test('writes its text to the clipboard and announces that it was copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const { wrapper, announce } = mountCopy(writeText)
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('/component/abc')
    expect(announce).toHaveBeenCalledWith('ID copied')
  })

  test('announces that it could not copy when the clipboard refuses', async () => {
    const { wrapper, announce } = mountCopy(vi.fn().mockRejectedValue(new Error('denied')))
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(announce).toHaveBeenCalledWith('The ID couldn\'t be copied')
    expect(announce).not.toHaveBeenCalledWith('ID copied')
  })

  test('its icon becomes a tick once copied, keeping its name, then goes back; copying again restarts the time', async () => {
    vi.useFakeTimers()
    const { wrapper } = mountCopy(vi.fn().mockResolvedValue(undefined))
    const tick = () => wrapper.find('[data-glyph="saved"]').exists()
    expect(tick()).toBe(false)

    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(tick()).toBe(true)
    expect(wrapper.findComponent(CopyGlyph).exists()).toBe(false)
    expect(wrapper.get('button').attributes('aria-label')).toBe('Copy ID')

    await vi.advanceTimersByTimeAsync(COPY_FEEDBACK_TIME - 1)
    await wrapper.get('button').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(COPY_FEEDBACK_TIME - 1)
    expect(tick()).toBe(true)

    await vi.advanceTimersByTimeAsync(1)
    expect(tick()).toBe(false)
    expect(wrapper.findComponent(CopyGlyph).exists()).toBe(true)
  })

  test('its icon becomes the error sign, never the tick, when the clipboard refuses', async () => {
    const { wrapper } = mountCopy(vi.fn().mockRejectedValue(new Error('denied')))
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-glyph="error"]').exists()).toBe(true)
    expect(wrapper.find('[data-glyph="saved"]').exists()).toBe(false)
  })

  test('leaves no timer behind when it goes away, before or after the copy finishes', async () => {
    vi.useFakeTimers()
    let finish!: () => void
    const { wrapper } = mountCopy(vi.fn().mockResolvedValueOnce(undefined).mockReturnValueOnce(new Promise<void>((resolve) => {
      finish = resolve
    })))
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(vi.getTimerCount()).toBe(1)
    await wrapper.get('button').trigger('click')
    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
    finish()
    await flushPromises()
    expect(vi.getTimerCount()).toBe(0)
  })
})
