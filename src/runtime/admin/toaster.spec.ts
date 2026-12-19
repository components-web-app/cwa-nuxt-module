// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { mountToaster } from '#cwa/admin/toaster'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('mountToaster (#457)', () => {
  test('mounts the toaster in the body, outside the app, so a site that isolates its own root never puts a message under a dialog', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    createApp({ render: () => null }).mount(container)

    const toaster = mountToaster()
    toaster.show({ id: 'a', tone: 'success', title: 'Published' })
    await nextTick()

    expect(container.querySelector('[data-testid="toaster"]')).toBeNull()
    expect(document.body.querySelector(':scope > div > [data-testid="toaster"]')).not.toBeNull()
    expect(document.querySelector('[data-toast-id="a"]')?.textContent).toContain('Published')

    toaster.dismiss('a')
    await vi.waitFor(() => expect(document.querySelector('[data-toast-id="a"]')).toBeNull())
  })
})
