// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { axe } from '../../../../../../test/utils/axe'
import { drawsFocusRing, fadesFocusRingFromText } from '../../../../../../test/utils/focus-ring'
import EnrolMethodChoice from './EnrolMethodChoice.vue'
import type { TwoFactorEnrolMethod } from '#cwa/api/auth/two-factor'

afterEach(() => {
  document.body.innerHTML = ''
})

function mountChoice(methods: TwoFactorEnrolMethod[], start: TwoFactorEnrolMethod) {
  const method = ref(start)
  const wrapper = mount(defineComponent(() => () => h(EnrolMethodChoice, { 'methods': methods, 'label': 'How you\'ll confirm it\'s you', 'modelValue': method.value, 'onUpdate:modelValue': (value: TwoFactorEnrolMethod) => {
    method.value = value
  } })), { attachTo: document.body })
  return { wrapper, method }
}

const cards = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[role="radio"]')
const nameOf = (card: ReturnType<ReturnType<typeof mount>['get']>) => document.getElementById(card.attributes('aria-labelledby')!)?.textContent?.trim()
const descriptionOf = (card: ReturnType<ReturnType<typeof mount>['get']>) => card.attributes('aria-describedby')!.split(' ').map(id => document.getElementById(id)?.textContent?.trim()).join(' ')

describe('choosing how to confirm it\'s you', () => {
  test('is a named radio group of cards, the passkey first and recommended, each named by its title and described by its line', async () => {
    const { wrapper } = mountChoice(['totp', 'passkey'], 'passkey')
    expect(wrapper.get('[role="radiogroup"]').attributes('aria-label')).toBe('How you\'ll confirm it\'s you')
    expect(cards(wrapper).map(nameOf)).toEqual(['Passkey', 'Authenticator app'])
    expect(descriptionOf(cards(wrapper)[0]!)).toBe('Recommended Use your fingerprint, face or screen lock. Nothing to type.')
    expect(descriptionOf(cards(wrapper)[1]!)).toBe('Enter a 6-digit code from an app such as Google Authenticator, 1Password or Bitwarden.')
    expect(cards(wrapper)[1]!.text()).not.toContain('Recommended')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('the chosen card is checked and marked with the accent border and tint; the other is not', async () => {
    const { wrapper } = mountChoice(['totp', 'passkey'], 'passkey')
    const [passkey, app] = cards(wrapper)
    expect(passkey!.attributes('aria-checked')).toBe('true')
    expect(app!.attributes('aria-checked')).toBe('false')
    expect(passkey!.classes()).toEqual(expect.arrayContaining(['cwa:data-[state=checked]:border-accent-fg', 'cwa:data-[state=checked]:bg-accent-tint']))
    expect(passkey!.attributes('data-state')).toBe('checked')
    expect(app!.attributes('data-state')).toBe('unchecked')
  })

  test('the whole card chooses, by click or the arrow keys', async () => {
    const { wrapper, method } = mountChoice(['totp', 'passkey'], 'passkey')
    await cards(wrapper)[1]!.trigger('click')
    expect(method.value).toBe('totp')
    await flushPromises()
    expect(cards(wrapper)[1]!.attributes('aria-checked')).toBe('true')
    ;(cards(wrapper)[1]!.element as HTMLElement).focus()
    await cards(wrapper)[1]!.trigger('keydown', { key: 'ArrowUp' })
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 0))
    await flushPromises()
    expect(document.activeElement).toBe(cards(wrapper)[0]!.element)
    expect(method.value).toBe('passkey')
  })

  test('each card draws the focus ring, never fading in from the text colour', () => {
    const { wrapper } = mountChoice(['totp', 'passkey'], 'passkey')
    expect(cards(wrapper)).toHaveLength(2)
    for (const card of cards(wrapper)) {
      expect(drawsFocusRing(card.classes())).toBe(true)
      expect(fadesFocusRingFromText(card.classes())).toBe(false)
    }
  })

  test('lists only the methods offered', () => {
    const { wrapper } = mountChoice(['totp'], 'totp')
    expect(cards(wrapper).map(nameOf)).toEqual(['Authenticator app'])
  })
})
