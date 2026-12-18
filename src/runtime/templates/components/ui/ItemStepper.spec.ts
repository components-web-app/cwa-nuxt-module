// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'
import { confirmLeaveItemKey } from '../core/ui/field-keys'
import ItemStepper from './ItemStepper.vue'

enableAutoUnmount(afterEach)

function mountStepper(modelValue: number, confirmLeave?: () => Promise<boolean>, total = 24) {
  return mount(ItemStepper, {
    props: { modelValue, total, noun: 'order' },
    attachTo: document.body,
    global: { provide: confirmLeave ? { [confirmLeaveItemKey as symbol]: confirmLeave } : {} },
  })
}

async function press(wrapper: ReturnType<typeof mountStepper>, name: 'previous' | 'next') {
  await wrapper.get(`[data-testid="item-${name}"]`).trigger('click')
  await flushPromises()
}

describe('CwaUiItemStepper', () => {
  test('says where the open item is and moves one before or after it', async () => {
    const wrapper = mountStepper(3)
    expect(wrapper.get('[data-testid="item-position"]').text()).toBe('3 of 24')
    expect(wrapper.findAll('button').map(button => button.attributes('aria-label'))).toEqual(['Previous order', 'Next order'])
    await press(wrapper, 'previous')
    await press(wrapper, 'next')
    expect(wrapper.emitted('update:modelValue')).toEqual([[2], [3]])
  })

  test.each([[1, 'previous'], [24, 'next']] as const)('at %i, %s is disabled, keeps its focus and does nothing', async (at, name) => {
    const wrapper = mountStepper(at)
    const button = wrapper.get(`[data-testid="item-${name}"]`)
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes('disabled')).toBeUndefined()
    await press(wrapper, name)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  test('an item with unsaved changes asks first, and stays when the answer is no', async () => {
    const confirm = vi.fn(async () => false)
    const wrapper = mountStepper(3, confirm)
    await press(wrapper, 'next')
    expect(confirm).toHaveBeenCalledOnce()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    confirm.mockResolvedValue(true)
    await press(wrapper, 'next')
    expect(wrapper.emitted('update:modelValue')).toEqual([[4]])
  })

  test('an item on its own has no stepper', () => {
    expect(mountStepper(1, undefined, 1).find('[data-testid="item-stepper"]').exists()).toBe(false)
  })

  test('draws its focus rings and passes axe', async () => {
    const wrapper = mountStepper(3)
    wrapper.findAll('button').forEach(button => expect(drawsFocusRing(button.classes())).toBe(true))
    expect(await axe(wrapper.element)).toHaveNoViolations()
  })
})
