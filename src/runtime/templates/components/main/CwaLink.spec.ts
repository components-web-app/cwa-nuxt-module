// @vitest-environment nuxt
import { describe, expect, test, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import CwaLink from './CwaLink.vue'

vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => ({ navigationDisabled: false }) }))

async function hrefOf(props: Record<string, unknown>) {
  const wrapper = await mountSuspended(CwaLink, { props, slots: { default: () => 'Read more' } })
  expect(wrapper.text()).toBe('Read more')
  return wrapper.find('a').attributes('href')
}

describe('CwaLink', () => {
  test.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' java\nscript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
  ])('%j keeps its text but links nowhere, so a click runs no code', async (address) => {
    expect(await hrefOf({ to: address })).toBeUndefined()
    expect(await hrefOf({ to: address, external: true })).toBeUndefined()
    expect(await hrefOf({ to: address, target: '_blank' })).toBeUndefined()
    expect(await hrefOf({ href: address })).toBeUndefined()
  })

  test.each(['https://example.com/page', 'mailto:a@example.com', 'tel:+441234567890', '/contact'])('%s is kept', async (address) => {
    expect(await hrefOf({ to: address })).toBe(address)
  })
})
