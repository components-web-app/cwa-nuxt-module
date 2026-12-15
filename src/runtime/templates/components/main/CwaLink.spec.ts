// @vitest-environment nuxt
import { describe, expect, test, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import CwaLink from './CwaLink.vue'

vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => ({ navigationDisabled: false }) }))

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

  test.each([undefined, null, ''])('with no address (%j), as for a route the visitor may not read, it shows its content and no link (api-components-bundle#736)', async (to) => {
    const wrapper = await mountSuspended(CwaLink, { props: { to } as Record<string, unknown>, slots: { default: () => 'Read more' } })
    expect(wrapper.text()).toBe('Read more')
    expect(wrapper.find('a').exists()).toBe(false)
  })

  test.each(['mailto:a@example.com', 'tel:+441234567890'])('%s opens in place, never in a new tab', async (to) => {
    const wrapper = await mountSuspended(CwaLink, { props: { to }, slots: { default: () => 'Call us' } })
    expect(wrapper.get('a').attributes('target')).toBe('_self')
  })

  test('an off-site address still opens in a new tab', async () => {
    const wrapper = await mountSuspended(CwaLink, { props: { to: 'https://example.com' }, slots: { default: () => 'Elsewhere' } })
    expect(wrapper.get('a').attributes('target')).toBe('_blank')
  })
})
