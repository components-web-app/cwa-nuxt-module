// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { axe } from '../../../../../test/utils/axe'
import PasswordRules from './PasswordRules.vue'
import { CwaServices } from '#cwa/cwa-services'

const { cwa } = vi.hoisted(() => ({ cwa: { current: {} as any } }))

vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => cwa.current }))

enableAutoUnmount(afterEach)

const policy = { minLength: 12, maxLength: 4096, notCompromised: true }

function answering(answer: () => Promise<unknown>) {
  const fetch = vi.fn(answer)
  cwa.current = { services: new CwaServices(), cwaFetch: { fetch } }
  return fetch
}

async function rules(password: string | null | undefined, answer: () => Promise<unknown> = async () => ({ ...policy })) {
  const fetch = answering(answer)
  const wrapper = mount(PasswordRules, { props: { password }, attachTo: document.body })
  await flushPromises()
  return { wrapper, fetch }
}

const rule = (wrapper: ReturnType<typeof mount>, name: string) => wrapper.find(`[data-rule="${name}"]`)

describe('CwaUiPasswordRules (#616)', () => {
  test('lists the rules the API sets, under the field', async () => {
    const { wrapper, fetch } = await rules('')

    expect(fetch).toHaveBeenCalledWith('/_/password_policy')
    expect(wrapper.get('ul').findAll('li').map(item => item.text())).toEqual([
      'Not yet: At least 12 characters',
      'It will be checked against passwords exposed in data breaches.',
    ])
  })

  test.each([
    ['', false],
    ['a'.repeat(11), false],
    ['a'.repeat(12), true],
    ['a'.repeat(40), true],
  ])('%j meets the length rule: %s', async (password, met) => {
    const { wrapper } = await rules(password)

    expect(rule(wrapper, 'min-length').attributes('data-met')).toBe(String(met))
    expect(rule(wrapper, 'min-length').text()).toBe(`${met ? 'Done' : 'Not yet'}: At least 12 characters`)
    expect(rule(wrapper, 'min-length').find('[data-glyph="saved"]').exists()).toBe(met)
  })

  test('is ticked off as the password is typed', async () => {
    const { wrapper } = await rules('a'.repeat(11))
    expect(rule(wrapper, 'min-length').attributes('data-met')).toBe('false')

    await wrapper.setProps({ password: 'a'.repeat(12) })
    expect(rule(wrapper, 'min-length').attributes('data-met')).toBe('true')

    await wrapper.setProps({ password: 'a'.repeat(11) })
    expect(rule(wrapper, 'min-length').attributes('data-met')).toBe('false')
  })

  test('counts characters as the API does, so an emoji is one character, not two', async () => {
    const { wrapper } = await rules(`${'a'.repeat(10)}😀`)
    expect(rule(wrapper, 'min-length').attributes('data-met')).toBe('false')

    await wrapper.setProps({ password: `${'a'.repeat(11)}😀` })
    expect(rule(wrapper, 'min-length').attributes('data-met')).toBe('true')
  })

  test('says nothing about the maximum until it is passed, and stops nothing being typed', async () => {
    const { wrapper } = await rules('a'.repeat(20), async () => ({ ...policy, maxLength: 20 }))
    expect(rule(wrapper, 'max-length').exists()).toBe(false)

    await wrapper.setProps({ password: 'a'.repeat(21) })
    expect(rule(wrapper, 'max-length').text()).toBe('Use 20 characters or fewer.')
    expect(rule(wrapper, 'max-length').find('[data-glyph="error"]').exists()).toBe(true)
  })

  test('leaves out the breach line when the API does not check for breaches', async () => {
    const { wrapper } = await rules('', async () => ({ ...policy, notCompromised: false }))

    expect(rule(wrapper, 'min-length').exists()).toBe(true)
    expect(rule(wrapper, 'not-compromised').exists()).toBe(false)
  })

  test('shows nothing when the rules can\'t be read, so the API\'s own message speaks on save', async () => {
    const { wrapper } = await rules('', async () => {
      throw new Error('offline')
    })

    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
  })

  test('shows nothing until the rules arrive, and the server never asks for them', async () => {
    const fetch = answering(async () => ({ ...policy }))

    const html = await renderToString(createSSRApp({ render: () => h(PasswordRules, { password: '' }) }))

    expect(fetch).not.toHaveBeenCalled()
    expect(html).not.toContain('characters')
  })

  test('takes the id it is given, so a field can be described by it', async () => {
    answering(async () => ({ ...policy }))
    const wrapper = mount(PasswordRules, { props: { password: '' }, attrs: { id: 'rules' }, attachTo: document.body })
    await flushPromises()

    expect(wrapper.get('ul').attributes('id')).toBe('rules')
  })

  test.each([
    ['empty', '', policy],
    ['met', 'a'.repeat(12), policy],
    ['too long', 'a'.repeat(21), { ...policy, maxLength: 20 }],
    ['without the breach check', '', { ...policy, notCompromised: false }],
  ])('has no axe violations when %s', async (_state, password, answer) => {
    const { wrapper } = await rules(password, async () => ({ ...answer }))

    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })
})
