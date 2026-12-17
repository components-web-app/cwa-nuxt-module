import { describe, expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import LiveRegion from './LiveRegion.vue'

describe('LiveRegion', () => {
  test('says its message politely in a region only a screen reader sees', async () => {
    const wrapper = mount(LiveRegion, { props: { message: '' }, attrs: { 'data-testid': 'announcer' } })
    const region = wrapper.get('[data-testid="announcer"]')

    expect(region.attributes('role')).toBe('status')
    expect(region.attributes('aria-live')).toBe('polite')
    expect(region.classes()).toContain('cwa:sr-only')
    expect(region.text()).toBe('')

    await wrapper.setProps({ message: 'Copied' })
    expect(region.text()).toBe('Copied')
  })
})
