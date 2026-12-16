// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import FieldStatusError from './FieldStatusError.vue'

describe('FieldStatusError', () => {
  test('a failed save offers Retry and Reset', () => {
    const wrapper = mount(FieldStatusError, { props: { message: 'The server couldn’t save this.' } })

    expect(wrapper.find('[data-testid="field-status-retry"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="field-status-reset"]').exists()).toBe(true)
  })

  test('a value the field refuses to send offers only Reset, as sending it again would be refused again', async () => {
    const wrapper = mount(FieldStatusError, { props: { message: 'Use a full address', canRetry: false } })

    expect(wrapper.find('[data-testid="field-status-retry"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Use a full address Change it, or Reset to put back the last saved value.')
    await wrapper.get('[data-testid="field-status-reset"]').trigger('click')
    expect(wrapper.emitted('reset')).toHaveLength(1)
  })
})
