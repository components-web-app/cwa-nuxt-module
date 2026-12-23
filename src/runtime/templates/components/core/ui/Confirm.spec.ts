// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import { installWebAuthn } from '../../../../../../test/utils/webauthn'
import type { FakeWebAuthn } from '../../../../../../test/utils/webauthn'
import Confirm from './Confirm.vue'

enableAutoUnmount(afterEach)

const typed = {
  title: 'Delete “Shaker kitchens”?',
  lines: [
    { text: '3 pages built from this template are deleted too. Visitors to their 3 addresses get “Page not found”.', emphasis: 'strong' as const },
    { text: 'The route /kitchens/shaker is kept, and visitors to it get “Page not found”.', emphasis: 'muted' as const },
    { text: 'This can\'t be undone.', emphasis: 'danger' as const },
  ],
  keep: 'Don\'t delete',
  go: 'Delete page',
  typed: { noun: 'page name', value: 'Shaker kitchens' },
}

function mountConfirm(props: Record<string, unknown> = typed) {
  return mount(Confirm, { props: props as any, attachTo: document.body })
}

const panel = () => document.querySelector<HTMLElement>('[data-testid="confirm"]')!
const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const go = () => q<HTMLButtonElement>('[data-testid="confirm-go"]')

async function type(value: string) {
  const input = q<HTMLInputElement>('[data-testid="confirm-typed"]')
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

describe('CwaUiConfirm (#461)', () => {
  test('stays centred above a slide-over editing dialog, never sliding over itself', async () => {
    mountConfirm()
    await flushPromises()

    const classes = panel().className.split(' ')
    expect(classes).toEqual(expect.arrayContaining(['cwa:top-1/2', 'cwa:left-1/2', 'cwa:-translate-x-1/2', 'cwa:-translate-y-1/2', 'cwa:z-context']))
    expect(classes.some(name => name.includes('slide-over') || name.includes('right-0'))).toBe(false)
  })

  test('rises into its centred place over a scrim that fades in (#461)', async () => {
    mountConfirm()
    await flushPromises()

    expect(panel().className.split(' ')).toContain('cwa:dialog-in')
    expect(q('[data-testid="confirm-scrim"]').className.split(' ')).toContain('cwa:overlay-in')
  })

  test('is an alert dialog with its title and text linked, the consequence in order, and Don\'t delete first', async () => {
    mountConfirm()
    await flushPromises()

    expect(panel().getAttribute('role')).toBe('alertdialog')
    expect(document.getElementById(panel().getAttribute('aria-labelledby')!)?.textContent?.trim()).toBe('Delete “Shaker kitchens”?')
    const description = document.getElementById(panel().getAttribute('aria-describedby')!)!
    expect([...description.querySelectorAll('[data-testid="confirm-line"]')].map(line => line.textContent?.trim())).toEqual(typed.lines.map(line => line.text))
    expect(description.querySelector('[data-testid="confirm-line"]')!.className).toContain('cwa:font-semibold')
    const buttons = [...panel().querySelectorAll('button')].map(button => button.getAttribute('data-testid'))
    expect(buttons).toEqual(['confirm-keep', 'confirm-go'])
  })

  test('the typed field takes focus, is labelled with what to type and is never pre-filled', async () => {
    mountConfirm()
    await flushPromises()

    const input = q<HTMLInputElement>('[data-testid="confirm-typed"]')
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('')
    expect(document.querySelector(`label[for="${input.id}"]`)?.textContent?.trim()).toBe('Type the page name, “Shaker kitchens”, to confirm')
  })

  test('Delete page stays off with its reason until the name matches, then does nothing different from any button', async () => {
    const wrapper = mountConfirm()
    await flushPromises()

    expect(go().getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(go().getAttribute('aria-describedby')!)?.textContent).toBe('Type the page name in the field above to turn this on.')
    go().click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  test('a danger line is bold and red, and no other line is', async () => {
    mountConfirm()
    await flushPromises()

    const red = [...panel().querySelectorAll('[data-testid="confirm-line"]')].filter(line => line.classList.contains('cwa:text-danger-fg'))
    expect(red.map(line => line.textContent?.trim())).toEqual(['This can\'t be undone.'])
    expect(red[0]!.classList.contains('cwa:font-semibold')).toBe(true)
  })

  test('no text shows under the field while what is typed can still become the name', async () => {
    mountConfirm()
    await flushPromises()

    for (const text of ['', 'Sha']) {
      await type(text)
      expect(q('[data-testid="confirm-helper"]')).toBeNull()
      expect(q('[data-testid="confirm-typed"]').hasAttribute('aria-describedby')).toBe(false)
    }
  })

  test('text that can no longer become the name is invalid, with aria-invalid true and the hint', async () => {
    mountConfirm()
    await flushPromises()

    await type('Sha')
    const input = q<HTMLInputElement>('[data-testid="confirm-typed"]')
    expect(input.hasAttribute('aria-invalid')).toBe(false)

    await type('Kitx')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(q('[data-testid="confirm-helper"]').textContent?.trim()).toBe('That doesn\'t match. Type Shaker kitchens.')
    expect(input.getAttribute('aria-describedby')).toBe(q('[data-testid="confirm-helper"]').id)
  })

  test('a match ignoring case and spaces turns Delete page on, says so once, and Enter confirms', async () => {
    const wrapper = mountConfirm()
    await flushPromises()

    await type('  shaker KITCHENS ')

    expect(go().hasAttribute('aria-disabled')).toBe(false)
    expect(q('[data-testid="confirm-helper"]')).toBeNull()
    expect(q('[data-testid="confirm-announcer"]').textContent).toBe('Matches. Delete page is on.')
    q('[data-testid="confirm-typed"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  test('Enter before it matches does nothing', async () => {
    const wrapper = mountConfirm()
    await flushPromises()
    await type('Shaker')

    q('[data-testid="confirm-typed"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()

    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  test.each([
    ['Don\'t delete', () => q<HTMLButtonElement>('[data-testid="confirm-keep"]').click()],
    ['Escape', () => panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['the scrim', () => q('[data-testid="confirm-scrim"]').click()],
  ])('%s cancels, once', async (_how, cancel) => {
    const wrapper = mountConfirm()
    await flushPromises()

    cancel()
    await flushPromises()

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  test('a simple confirm has no field, focuses the safe action and confirms at once', async () => {
    const wrapper = mountConfirm({ title: 'Remove this component?', description: 'It is used in 3 places.', keep: 'Keep it', go: 'Remove' })
    await flushPromises()

    expect(document.querySelector('[data-testid="confirm-typed"]')).toBeNull()
    expect(document.activeElement).toBe(q('[data-testid="confirm-keep"]'))
    go().click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  test('a second action sits between the safe action and the main one, takes focus, and answers extra; the main one answers go', async () => {
    const wrapper = mountConfirm({ title: 'Delete this component?', description: 'It is used in 3 places.', keep: 'Cancel', extra: 'Remove from this location only', go: 'Delete from all 3 places' })
    await flushPromises()

    const buttons = [...panel().querySelectorAll('button')].map(button => button.getAttribute('data-testid'))
    expect(buttons).toEqual(['confirm-keep', 'confirm-extra', 'confirm-go'])
    expect(document.activeElement).toBe(q('[data-testid="confirm-extra"]'))
    q<HTMLButtonElement>('[data-testid="confirm-extra"]').click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['extra']])
  })

  test('an action someone may not take is shown, disabled, saying why, and never answered (#634)', async () => {
    const reason = 'Someone who can publish needs to do this.'
    const wrapper = mountConfirm({ title: 'Delete this component?', keep: 'Cancel', extra: 'Remove from here', alternative: 'Delete draft', go: 'Delete entire component', blocked: { extra: reason, go: reason } })
    await flushPromises()

    const button = (id: string) => q<HTMLButtonElement>(`[data-testid="confirm-${id}"]`)
    expect(button('extra').getAttribute('aria-disabled')).toBe('true')
    expect(button('extra').getAttribute('title')).toBe(reason)
    expect(button('go').getAttribute('title')).toBe(reason)
    expect(button('alternative').getAttribute('aria-disabled')).toBeNull()
    expect(document.activeElement).toBe(q('[data-testid="confirm-keep"]'))
    button('extra').click()
    button('go').click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toBeUndefined()
    button('alternative').click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['alternative']])
  })

  test('a third action sits after the second, keeps focus on the second, and answers alternative', async () => {
    const wrapper = mountConfirm({ title: 'Delete this component?', keep: 'Don\'t delete', extra: 'Remove from here', alternative: 'Discard unpublished changes', go: 'Delete from all 3 places' })
    await flushPromises()

    const buttons = [...panel().querySelectorAll('button')].map(button => button.textContent?.trim())
    expect(buttons).toEqual(['Don\'t delete', 'Remove from here', 'Discard unpublished changes', 'Delete from all 3 places'])
    expect(document.activeElement).toBe(q('[data-testid="confirm-extra"]'))
    q<HTMLButtonElement>('[data-testid="confirm-alternative"]').click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['alternative']])
  })

  const draftChoice = { title: 'Delete this component?', keep: 'Cancel', extra: 'Delete draft', extraTone: 'danger', go: 'Delete entire component' }
  const sharedDraftChoice = { title: 'Delete this component?', keep: 'Cancel', extra: 'Remove from here', alternative: 'Delete draft', alternativeTone: 'danger', go: 'Delete entire component' }

  test('a destructive second action never takes focus, so Enter as it opens deletes nothing: Cancel does', async () => {
    mountConfirm(draftChoice)
    await flushPromises()

    expect(document.activeElement).toBe(q('[data-testid="confirm-keep"]'))
  })

  test.each([
    ['second', draftChoice, 'confirm-extra'],
    ['third', sharedDraftChoice, 'confirm-alternative'],
  ])('a destructive %s action has the danger look, a safe one keeps the plain look', async (_which, props, testId) => {
    mountConfirm(props)
    await flushPromises()

    expect(q(`[data-testid="${testId}"]`).className).toContain('cwa:text-danger-fg')
    expect(q('[data-testid="confirm-keep"]').className).not.toContain('cwa:text-danger-fg')
    if (props.alternative) {
      expect(q('[data-testid="confirm-extra"]').className).not.toContain('cwa:text-danger-fg')
    }
  })

  test.each([
    ['two', draftChoice, ['confirm-extra', 'confirm-go']],
    ['three', sharedDraftChoice, ['confirm-extra', 'confirm-alternative', 'confirm-go']],
  ])('with %s actions, Cancel sits on its own side of one wrapping row and the actions sit together on the other, never stacked full width', async (_count, props, actions) => {
    mountConfirm(props)
    await flushPromises()

    const keep = q('[data-testid="confirm-keep"]')
    const group = q(`[data-testid="${actions[0]}"]`).parentElement!
    expect([...group.querySelectorAll('button')].map(button => button.getAttribute('data-testid'))).toEqual(actions)
    expect(group.contains(keep)).toBe(false)
    expect(group.className.split(' ')).toEqual(expect.arrayContaining(['cwa:ms-auto', 'cwa:flex', 'cwa:flex-wrap', 'cwa:justify-end']))
    const row = group.parentElement!
    expect(row.contains(keep)).toBe(true)
    expect(row.className.split(' ')).toEqual(expect.arrayContaining(['cwa:flex', 'cwa:flex-wrap']))
    expect(`${row.className} ${group.className}`).not.toMatch(/grid/)
  })

  test.each([
    ['two', draftChoice],
    ['three', sharedDraftChoice],
  ])('with %s actions, has no axe violations', async (_count, props) => {
    mountConfirm(props)
    await flushPromises()

    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('an alert with no main action has one button, OK, focused as it opens and alone at the end, and answers cancel', async () => {
    const wrapper = mountConfirm({ title: 'Can\'t add after', description: 'This group is full: 6 of 6 components.', keep: 'OK' })
    await flushPromises()

    expect(panel().getAttribute('role')).toBe('alertdialog')
    expect([...panel().querySelectorAll('button')].map(button => button.textContent!.trim())).toEqual(['OK'])
    expect(document.querySelector('[data-testid="confirm-go"]')).toBeNull()
    expect(document.activeElement).toBe(q('[data-testid="confirm-keep"]'))
    expect(q('[data-testid="confirm-keep"]').parentElement!.className).toContain('cwa:justify-end')
    expect(q('[data-testid="confirm-keep"]').parentElement!.className).not.toContain('cwa:grid-cols-2')
    q('[data-testid="confirm-keep"]').click()
    await flushPromises()
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  test('a list is read out as a list in the dialog\'s description, in order, with no axe violations', async () => {
    mountConfirm({ title: 'Nothing can be placed here', list: ['This group is full', 'This group does not allow Body Text'], keep: 'OK' })
    await flushPromises()

    const description = document.getElementById(panel().getAttribute('aria-describedby')!)!
    expect([...description.querySelectorAll('ul > li')].map(item => item.textContent!.trim())).toEqual(['This group is full', 'This group does not allow Body Text'])
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('the main action answers go', async () => {
    const wrapper = mountConfirm({ title: 'Remove this component?', keep: 'Keep it', go: 'Remove' })
    await flushPromises()

    go().click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['go']])
  })

  test('Escape answers cancel with a second action', async () => {
    const wrapper = mountConfirm({ title: 'Delete this component?', keep: 'Cancel', extra: 'Remove from this location only', go: 'Delete from all 3 places' })
    await flushPromises()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  test.each(['empty', 'wrong', 'right'] as const)('has no axe violations when the typed field is %s', async (state) => {
    mountConfirm()
    await flushPromises()
    state !== 'empty' && await type(state === 'wrong' ? 'Kitx' : 'Shaker kitchens')

    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('a confirm that asks for the password', () => {
  const live = (submit: (password: string) => Promise<string | undefined>, error?: string) => ({
    title: 'Let “Helper” make live changes?',
    lines: [{ text: 'It will be able to publish.' }],
    keep: 'Keep it off',
    go: 'Turn on live changes',
    password: { submit, error },
  })
  const field = () => q<HTMLInputElement>('[data-testid="confirm-password"]')

  async function enter(value: string) {
    field().value = value
    field().dispatchEvent(new Event('input'))
    await flushPromises()
  }

  test('the password field takes focus, is labelled, is filled only by a password manager, and Turn on stays off until something is typed', async () => {
    const submit = vi.fn(async () => undefined)
    mountConfirm(live(submit))
    await flushPromises()

    expect(document.activeElement).toBe(field())
    expect(field().type).toBe('password')
    expect(field().getAttribute('autocomplete')).toBe('current-password')
    expect(field().value).toBe('')
    expect(document.querySelector(`label[for="${field().id}"]`)?.textContent?.trim()).toBe('Your current password')
    expect(go().getAttribute('aria-disabled')).toBe('true')
    go().click()
    await flushPromises()
    expect(submit).not.toHaveBeenCalled()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a refused password keeps it open with the reason on the field, empties it, and the next one is sent and answers go', async () => {
    const submit = vi.fn<(password: string) => Promise<string | undefined>>().mockResolvedValueOnce('The password is not correct.').mockResolvedValueOnce(undefined)
    const wrapper = mountConfirm(live(submit))
    await flushPromises()

    await enter('wrong')
    go().click()
    await flushPromises()
    expect(submit).toHaveBeenLastCalledWith('wrong')
    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(panel()).not.toBeNull()
    expect(field().value).toBe('')
    expect(field().getAttribute('aria-invalid')).toBe('true')
    const error = q('[data-testid="confirm-password-error"]')
    expect(error.textContent?.trim()).toBe('The password is not correct.')
    expect(field().getAttribute('aria-describedby')).toBe(error.id)
    expect(document.activeElement).toBe(field())
    expect(await axe(document.body)).toHaveNoViolations()

    await enter('right')
    expect(document.querySelector('[data-testid="confirm-password-error"]')).toBeNull()
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(submit).toHaveBeenLastCalledWith('right')
    expect(wrapper.emitted('confirm')).toEqual([['go']])
    expect(document.querySelector('[data-testid="confirm-password"]')).toBeNull()
  })

  test('it opens with a reason it was given, and is busy while the password is checked', async () => {
    let settle: (error?: string) => void = () => {}
    const submit = vi.fn(() => new Promise<string | undefined>((resolve) => {
      settle = resolve
    }))
    const wrapper = mountConfirm(live(submit, 'Too many password attempts. Try again in 10 minutes.'))
    await flushPromises()

    expect(q('[data-testid="confirm-password-error"]').textContent?.trim()).toBe('Too many password attempts. Try again in 10 minutes.')
    await enter('secret')
    go().click()
    go().click()
    await flushPromises()
    expect(submit).toHaveBeenCalledTimes(1)
    expect(go().getAttribute('aria-busy')).toBe('true')
    settle()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['go']])
  })

  test('Keep it off sends nothing, and the field goes with the dialog', async () => {
    const submit = vi.fn(async () => undefined)
    const wrapper = mountConfirm(live(submit))
    await flushPromises()

    await enter('secret')
    q<HTMLButtonElement>('[data-testid="confirm-keep"]').click()
    await flushPromises()
    expect(submit).not.toHaveBeenCalled()
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(document.querySelector('[data-testid="confirm-password"]')).toBeNull()
  })
})

describe('a confirm that asks for a second factor beside the password (#657)', () => {
  const field = () => q<HTMLInputElement>('[data-testid="confirm-password"]')
  const codeField = () => q<HTMLInputElement>('[data-testid="confirm-code"]')
  const passkeyButton = () => document.querySelector<HTMLButtonElement>('[data-testid="confirm-passkey"]')
  const stepUp = (password: Record<string, unknown>) => ({
    title: 'Let “Helper” make live changes?',
    keep: 'Keep it off',
    go: 'Turn on live changes',
    password,
  })

  async function fill(input: HTMLInputElement, value: string) {
    input.value = value
    input.dispatchEvent(new Event('input'))
    await flushPromises()
  }

  afterEach(() => {
    webAuthn?.restore()
    webAuthn = undefined
  })

  test('without two-factor sign-in it asks for the password alone', async () => {
    mountConfirm(stepUp({ submit: vi.fn() }))
    await flushPromises()
    expect(document.querySelector('[data-testid="confirm-code"]')).toBeNull()
  })

  test('for an admin with two-factor sign-in it asks for both, as a one-time code, and sends them together', async () => {
    const submit = vi.fn(async () => undefined)
    const wrapper = mountConfirm(stepUp({ submit, twoFactor: { methods: ['totp', 'recovery'] } }))
    await flushPromises()

    expect(document.activeElement).toBe(field())
    expect(codeField().getAttribute('autocomplete')).toBe('one-time-code')
    expect(codeField().getAttribute('inputmode')).toBe('text')
    expect(document.querySelector(`label[for="${codeField().id}"]`)?.textContent?.trim()).toBe('Code from your authenticator app, or a recovery code')
    await fill(field(), 'secret')
    expect(go().getAttribute('aria-disabled')).toBe('true')
    expect(await axe(document.body)).toHaveNoViolations()
    await fill(codeField(), ' 123456 ')
    go().click()
    await flushPromises()
    expect(submit).toHaveBeenCalledWith('secret', '123456')
    expect(wrapper.emitted('confirm')).toEqual([['go']])
  })

  test('without recovery codes the code field asks for digits', async () => {
    mountConfirm(stepUp({ submit: vi.fn(), twoFactor: { methods: ['totp'] } }))
    await flushPromises()
    expect(codeField().getAttribute('inputmode')).toBe('numeric')
    expect(document.querySelector(`label[for="${codeField().id}"]`)?.textContent?.trim()).toBe('Code from your authenticator app')
  })

  test('a refusal naming the code shows the field with the reason, keeps the password and sends both again', async () => {
    const submit = vi.fn<(password: string, code?: unknown) => Promise<unknown>>()
      .mockResolvedValueOnce({ twoFactor: { methods: ['totp'], message: 'Confirm with a code from your authenticator app.' } })
      .mockResolvedValueOnce(undefined)
    const wrapper = mountConfirm(stepUp({ submit }))
    await flushPromises()

    await fill(field(), 'secret')
    go().click()
    await flushPromises()
    expect(submit).toHaveBeenLastCalledWith('secret')
    expect(document.activeElement).toBe(codeField())
    const error = q('[data-testid="confirm-code-error"]')
    expect(error.textContent?.trim()).toBe('Confirm with a code from your authenticator app.')
    expect(codeField().getAttribute('aria-describedby')).toBe(error.id)
    expect(field().value).toBe('secret')
    expect(await axe(document.body)).toHaveNoViolations()

    await fill(codeField(), '654321')
    expect(document.querySelector('[data-testid="confirm-code-error"]')).toBeNull()
    codeField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(submit).toHaveBeenLastCalledWith('secret', '654321')
    expect(wrapper.emitted('confirm')).toEqual([['go']])
  })

  test('a password given elsewhere is not asked again: only the code is, and the given password is sent', async () => {
    const submit = vi.fn(async () => undefined)
    mountConfirm(stepUp({ submit, given: 'typed-in-the-form', twoFactor: { methods: ['totp'] } }))
    await flushPromises()
    expect(document.querySelector('[data-testid="confirm-password"]')).toBeNull()
    expect(document.activeElement).toBe(codeField())
    await fill(codeField(), '111222')
    go().click()
    await flushPromises()
    expect(submit).toHaveBeenCalledWith('typed-in-the-form', '111222')
  })

  let webAuthn: FakeWebAuthn | undefined
  function withPasskeys() {
    webAuthn = installWebAuthn()
  }

  test.each([
    ['passkeys are not a method', ['totp'], true],
    ['the browser has no passkeys', ['totp', 'passkey'], false],
  ])('Use a passkey is not offered when %s', async (_, methods, browserHasThem) => {
    browserHasThem && withPasskeys()
    mountConfirm(stepUp({ submit: vi.fn(), passkey: vi.fn(), twoFactor: { methods } }))
    await flushPromises()
    expect(passkeyButton()).toBeNull()
  })

  test('Use a passkey asks for the password first, then sends the passkey in place of a code', async () => {
    const credential = { id: 'cred', type: 'public-key' }
    const passkey = vi.fn(async () => credential)
    const submit = vi.fn(async () => undefined)
    withPasskeys()
    const wrapper = mountConfirm(stepUp({ submit, passkey, twoFactor: { methods: ['totp', 'passkey'] } }))
    await flushPromises()
    expect(await axe(document.body)).toHaveNoViolations()
    passkeyButton()!.click()
    await flushPromises()
    expect(passkey).not.toHaveBeenCalled()
    expect(q('[data-testid="confirm-password-error"]').textContent?.trim()).toBe('Enter your password first.')

    await fill(field(), 'secret')
    passkeyButton()!.click()
    await flushPromises()
    expect(submit).toHaveBeenCalledWith('secret', credential)
    expect(wrapper.emitted('confirm')).toEqual([['go']])
  })

  test('a blocked second factor says so and offers no code, recovery code or passkey, with Go off', async () => {
    withPasskeys()
    const blocked = 'Two-factor sign-in is blocked until 10/12/2026 09:30. An administrator can reset it sooner.'
    const submit = vi.fn(async () => ({ twoFactor: { methods: [], message: blocked, blocked: true } }))
    const wrapper = mountConfirm(stepUp({ submit, passkey: vi.fn(), twoFactor: { methods: ['totp', 'passkey', 'recovery'] } }))
    await flushPromises()
    await fill(field(), 'secret')
    await fill(codeField(), '123456')
    go().click()
    await flushPromises()
    expect(q('[data-testid="confirm-code-error"]').textContent?.trim()).toBe(blocked)
    expect(codeField()).toBeNull()
    expect(passkeyButton()).toBeNull()
    expect(go().disabled || go().getAttribute('aria-disabled') === 'true').toBe(true)
    go().click()
    await flushPromises()
    expect(submit).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a second factor that locks moves focus from the code field to the message that replaces it (#746)', async () => {
    const blocked = 'Two-factor sign-in is blocked until 10/12/2026 09:30. An administrator can reset it sooner.'
    const submit = vi.fn(async () => ({ twoFactor: { methods: [], message: blocked, blocked: true } }))
    mountConfirm(stepUp({ submit, twoFactor: { methods: ['totp', 'recovery'] } }))
    await flushPromises()
    await fill(field(), 'secret')
    await fill(codeField(), '123456')
    codeField().focus()
    go().click()
    await flushPromises()
    expect(codeField()).toBeNull()
    const message = q('[data-testid="confirm-code-error"]')
    expect(message.textContent?.trim()).toBe(blocked)
    expect(document.activeElement).toBe(message)
    expect(message.getAttribute('tabindex')).toBe('-1')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('too many wrong codes keeps the code field, and focus on it, with the wait (#746)', async () => {
    const submit = vi.fn(async () => ({ twoFactor: { methods: [], message: 'Too many wrong codes. Try again in 15 minutes.' } }))
    mountConfirm(stepUp({ submit, twoFactor: { methods: ['totp', 'recovery'] } }))
    await flushPromises()
    await fill(field(), 'secret')
    await fill(codeField(), '123456')
    go().click()
    await flushPromises()
    expect(q('[data-testid="confirm-code-error"]').textContent?.trim()).toBe('Too many wrong codes. Try again in 15 minutes.')
    expect(document.activeElement).toBe(codeField())
  })

  test('a cancelled passkey keeps it open and says so on the code field', async () => {
    withPasskeys()
    const submit = vi.fn(async () => undefined)
    const passkey = vi.fn(async () => Promise.reject(new Error('The passkey wasn\'t used.')))
    const wrapper = mountConfirm(stepUp({ submit, passkey, twoFactor: { methods: ['passkey'] } }))
    await flushPromises()
    await fill(field(), 'secret')
    passkeyButton()!.click()
    await flushPromises()
    expect(submit).not.toHaveBeenCalled()
    expect(q('[data-testid="confirm-code-error"]').textContent?.trim()).toBe('The passkey wasn\'t used.')
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })
})

describe('a confirm that does its work before it closes (#858)', () => {
  const choices = { title: 'Delete this component?', keep: 'Cancel', extra: 'Remove from here', alternative: 'Permanently delete draft', alternativeTone: 'danger', go: 'Permanently delete' }
  const button = (id: string) => q<HTMLButtonElement>(`[data-testid="confirm-${id}"]`)
  const stillWorking = () => document.querySelector('[data-testid="confirm-working"]')?.textContent?.trim() ?? ''

  function working() {
    let finish!: () => void
    const work = vi.fn(() => new Promise<void>((resolve) => {
      finish = resolve
    }))
    return { work, finish: () => finish() }
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  test.each([
    ['go', 'go'],
    ['extra', 'extra'],
    ['alternative', 'alternative'],
  ] as const)('choosing %s keeps it open with a loader on that action until its work has finished, then answers it', async (id, choice) => {
    const { work, finish } = working()
    const wrapper = mountConfirm({ ...choices, work })
    await flushPromises()

    button(id).click()
    await flushPromises()
    expect(work).toHaveBeenCalledExactlyOnceWith(choice)
    expect(panel()).not.toBeNull()
    expect(button(id).getAttribute('aria-busy')).toBe('true')
    expect(wrapper.emitted('confirm')).toBeUndefined()

    finish()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([[choice]])
    expect(document.querySelector('[data-testid="confirm"]')).toBeNull()
  })

  test('while it works, the other actions are disabled, and Cancel, Escape and the scrim do nothing', async () => {
    const { work, finish } = working()
    const wrapper = mountConfirm({ ...choices, work })
    await flushPromises()

    button('go').click()
    await flushPromises()
    expect(button('extra').getAttribute('aria-disabled')).toBe('true')
    expect(button('alternative').getAttribute('aria-disabled')).toBe('true')
    button('extra').click()
    button('keep').click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    q('[data-testid="confirm-scrim"]').click()
    await flushPromises()
    expect(work).toHaveBeenCalledOnce()
    expect(panel()).not.toBeNull()
    expect(wrapper.emitted('cancel')).toBeUndefined()
    expect(wrapper.emitted('confirm')).toBeUndefined()

    finish()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['go']])
    expect(wrapper.emitted('cancel')).toBeUndefined()
  })

  test('says "Still working…" under the actions once it has worked for 3 seconds, and not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { work, finish } = working()
    mountConfirm({ ...choices, work })
    await flushPromises()

    button('go').click()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(2999)
    expect(stillWorking()).toBe('')
    await vi.advanceTimersByTimeAsync(1)
    expect(stillWorking()).toBe('Still working…')
    expect(q('[data-testid="confirm-working"]').getAttribute('role')).toBe('status')
    const actions = button('go').closest('[data-testid="confirm"] > div:not([data-testid])')
    expect(actions && (actions.compareDocumentPosition(q('[data-testid="confirm-working"]')) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy()

    finish()
    await flushPromises()
    expect(document.querySelector('[data-testid="confirm"]')).toBeNull()
  })

  test('without work it closes on the choice, as before', async () => {
    const wrapper = mountConfirm(choices)
    await flushPromises()

    button('go').click()
    await flushPromises()
    expect(wrapper.emitted('confirm')).toEqual([['go']])
    expect(document.querySelector('[data-testid="confirm-working"]')).toBeNull()
  })

  test('while it works it has no axe violations', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { work } = working()
    mountConfirm({ ...choices, work })
    await flushPromises()
    button('go').click()
    await vi.advanceTimersByTimeAsync(3000)
    vi.useRealTimers()

    expect(await axe(document.body)).toHaveNoViolations()
  })
})
