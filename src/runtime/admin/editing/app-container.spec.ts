// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { createApp, h } from 'vue'
import { appContainer } from './app-container'

describe('appContainer', () => {
  test('is the element the app was mounted in', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({ render: () => h('span') })
    app.mount(host)

    expect(appContainer(app)).toBe(host)

    app.unmount()
    host.remove()
  })

  test('is nothing before the app is mounted, so a caller chooses its own fallback', () => {
    expect(appContainer(createApp({ render: () => null }))).toBeUndefined()
  })
})
