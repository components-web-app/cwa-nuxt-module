// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, provide, ref } from 'vue'
import type { Ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'
import { shownColour } from '../../../../../test/utils/kit-css'
import { fieldGroupKey, formSurfaceKey } from '../core/ui/field-keys'
import Input from './Input.vue'
import { CwaServices } from '#cwa/cwa-services'
import { fieldDisabled, placeholderLook } from '../core/ui/field-looks'

const { cwa } = vi.hoisted(() => ({ cwa: { current: {} as any } }))

vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => cwa.current }))

enableAutoUnmount(afterEach)

function policyAnswered() {
  const fetch = vi.fn(async () => ({ minLength: 12, maxLength: 4096, notCompromised: true }))
  cwa.current = { services: new CwaServices(), cwaFetch: { fetch } }
  return fetch
}

async function rulesAsked() {
  await vi.waitFor(() => expect(cwa.current.cwaFetch.fetch).toHaveBeenCalled())
  await flushPromises()
}

describe('CwaUiInput (#459)', () => {
  test('is a text field named by its label that reports what is typed', async () => {
    const wrapper = mount(Input, { props: { label: 'Title', modelValue: 'Old' } })
    const input = wrapper.get('input')

    expect(wrapper.get(`label[for="${input.attributes('id')}"]`).text()).toBe('Title')
    expect(input.element.value).toBe('Old')
    await input.setValue('New')
    expect(wrapper.emitted('update:modelValue')).toEqual([['New']])
  })

  test('a nullable field reports an emptied value as null, others as an empty string', async () => {
    const nullable = mount(Input, { props: { label: 'Subtitle', modelValue: 'x', nullable: true } })
    await nullable.get('input').setValue('')
    expect(nullable.emitted('update:modelValue')).toEqual([[null]])

    const plain = mount(Input, { props: { label: 'Subtitle', modelValue: 'x' } })
    await plain.get('input').setValue('')
    expect(plain.emitted('update:modelValue')).toEqual([['']])
  })

  test('a hidden label still names the field, and the suffix slot sits in the box', () => {
    const wrapper = mount(Input, {
      props: { label: 'Search', labelHidden: true, modelValue: '' },
      slots: { suffix: () => h('span', { 'data-testid': 'suffix' }, 'px') },
    })

    expect(wrapper.get('label').classes()).toContain('cwa:sr-only')
    const box = wrapper.get('input').element.parentElement!
    expect(box.querySelector('[data-testid="suffix"]')).not.toBeNull()
  })

  test('has no axe violations', async () => {
    const wrapper = mount(Input, { props: { label: 'Title', description: 'Shown as the heading.', modelValue: 'x' }, attachTo: document.body })

    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  describe('a prefix and a suffix', () => {
    const named = (wrapper: ReturnType<typeof mount>) => wrapper.get('input').attributes('aria-labelledby')?.split(' ').map(id => document.getElementById(id)!.textContent?.trim())

    test.each([
      [{ prefix: '£' }, ['Price', '£']],
      [{ suffix: 'kg' }, ['Price', 'kg']],
      [{ prefix: '£', suffix: 'each' }, ['Price', '£', 'each']],
    ])('%o is read once, as part of the name, and never joins the value', async (affixes, name) => {
      const wrapper = mount(Input, { props: { label: 'Price', modelValue: '20.99', ...affixes }, attachTo: document.body })

      expect(named(wrapper)).toEqual(name)
      wrapper.findAll('[data-testid="input-prefix"], [data-testid="input-suffix"]').forEach(affix => expect(affix.attributes('aria-hidden')).toBe('true'))
      expect(wrapper.get('input').element.value).toBe('20.99')
      await wrapper.get('input').setValue('21')
      expect(wrapper.emitted('update:modelValue')).toEqual([['21']])
      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
    })

    test('a field with neither keeps its label alone as its name', () => {
      const wrapper = mount(Input, { props: { label: 'Title', modelValue: '' }, attachTo: document.body })

      expect(wrapper.get('input').attributes('aria-labelledby')).toBeUndefined()
    })

    test.each(['input-prefix', 'input-suffix'])('a click on the %s focuses the input', async (testId) => {
      const wrapper = mount(Input, { props: { label: 'Price', modelValue: '', prefix: '£', suffix: 'each' }, attachTo: document.body })
      await wrapper.get(`[data-testid="${testId}"]`).trigger('click')

      expect(document.activeElement).toBe(wrapper.get('input').element)
    })

    test('a long one is cut at half the field, or at a quarter each when there are two, so the value keeps its room', () => {
      const one = mount(Input, { props: { label: 'Website', modelValue: '', prefix: 'https://www.example.com/a/long/path/' } })
      expect(one.get('[data-testid="input-prefix"]').classes()).toEqual(expect.arrayContaining(['cwa:truncate', 'cwa:max-w-1/2']))

      const two = mount(Input, { props: { label: 'Website', modelValue: '', prefix: 'https://', suffix: '.example.com' } })
      two.findAll('[data-testid="input-prefix"], [data-testid="input-suffix"]').forEach(affix => expect(affix.classes()).toContain('cwa:max-w-1/4'))
    })

    test('it is muted, full strength on a refused field, where muted fails contrast, and as faint as the value when disabled', () => {
      const colour = (props: Record<string, unknown>) => shownColour(mount(Input, { props: { label: 'Price', modelValue: '', prefix: '£', ...props }, global: { provide: { [formSurfaceKey as symbol]: { unsaved: () => false, register: () => () => {} } } } }).get('[data-testid="input-prefix"]').element)

      expect([colour({}), colour({ invalid: 'Enter a price.' }), colour({ disabled: true })]).toEqual(['muted-on-field', 'fg', 'fg-disabled'])
    })
  })

  describe('a revealable password', () => {
    const toggle = (wrapper: ReturnType<typeof mount>) => wrapper.find('[data-testid="input-reveal"]')

    test('shows and hides the typed password with a pressed toggle named for what it does, keeping focus and the value in the field, with no axe violations either way', async () => {
      const wrapper = mount(Input, { props: { label: 'New password', type: 'password', autocomplete: 'new-password', revealable: true, modelValue: 'secret' }, attachTo: document.body })
      const input = wrapper.get('input')
      const button = toggle(wrapper)
      expect(input.attributes('type')).toBe('password')
      expect(button.element.tagName).toBe('BUTTON')
      expect(button.attributes('type')).toBe('button')
      expect(button.attributes('aria-pressed')).toBe('false')
      expect(button.attributes('aria-label')).toBe('Show password')
      expect(button.attributes('aria-controls')).toBe(input.attributes('id'))
      expect(button.find('[data-testid="icon-eye"]').exists()).toBe(true)
      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()

      input.element.focus()
      const pointer = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      button.element.dispatchEvent(pointer)
      expect(pointer.defaultPrevented).toBe(true)
      await button.trigger('click')
      expect(input.attributes('type')).toBe('text')
      expect(input.element.value).toBe('secret')
      expect(input.attributes('autocomplete')).toBe('new-password')
      expect(button.attributes('aria-pressed')).toBe('true')
      expect(button.attributes('aria-label')).toBe('Hide password')
      expect(button.find('[data-testid="icon-eye-off"]').exists()).toBe(true)
      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()

      await input.setValue('secret2')
      expect(wrapper.emitted('update:modelValue')).toEqual([['secret2']])
      await button.trigger('click')
      expect(input.attributes('type')).toBe('password')
    })

    test('its toggle draws a focus ring and has a hit area on touch', () => {
      const wrapper = mount(Input, { props: { label: 'Password', type: 'password', revealable: true, modelValue: '' } })
      const classes = toggle(wrapper).classes()
      expect(drawsFocusRing(classes)).toBe(true)
      expect(classes).not.toContain('cwa:outline-none')
      expect(classes).toEqual(expect.arrayContaining(['cwa:pointer-coarse:min-h-hit', 'cwa:pointer-coarse:min-w-hit']))
    })

    test('goes back to hidden once the field is emptied, as after a save', async () => {
      const wrapper = mount(Input, { props: { label: 'Password', type: 'password', revealable: true, modelValue: 'secret' } })
      await toggle(wrapper).trigger('click')
      expect(wrapper.get('input').attributes('type')).toBe('text')
      await wrapper.setProps({ modelValue: '' })
      expect(wrapper.get('input').attributes('type')).toBe('password')
    })

    test.each([
      ['a password field that did not ask for it', { type: 'password' }],
      ['a text field', { type: 'text', revealable: true }],
    ])('has no toggle on %s', (_, props) => {
      const wrapper = mount(Input, { props: { label: 'Field', modelValue: '', ...props } })
      expect(toggle(wrapper).exists()).toBe(false)
    })

    test('a disabled field\'s toggle is disabled too', () => {
      const wrapper = mount(Input, { props: { label: 'Password', type: 'password', revealable: true, disabled: true, modelValue: '' } })
      expect(toggle(wrapper).attributes('disabled')).toBeDefined()
    })
  })

  describe('while its resource is being published, deleted or added', () => {
    test('is read-only rather than disabled, keeps its focus, and names the reason to a screen reader', async () => {
      cwa.current = { services: new CwaServices() }
      const busy = ref<'publishing' | false>('publishing')
      const value = ref('stored')
      const model = { model: value, remoteChange: { value: undefined }, busy }
      const wrapper = mount(Input, { props: { label: 'Title', model }, attachTo: document.body })
      const input = wrapper.find('input')
      expect(input.attributes('readonly')).toBeDefined()
      expect(input.attributes('disabled')).toBeUndefined()
      const described = (input.attributes('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ')
      expect(described).toContain('Publishing…')
      await input.setValue('typed')
      expect(value.value).toBe('stored')
      busy.value = false
      await flushPromises()
      expect(wrapper.find('input').attributes('readonly')).toBeUndefined()
      await wrapper.find('input').setValue('typed')
      expect(value.value).toBe('typed')
    })
    test('while another window deletes its component it is read-only and says "This component is being deleted." (#858)', () => {
      cwa.current = { services: new CwaServices() }
      const model = { model: ref('stored'), remoteChange: { value: undefined }, busy: ref<'beingDeleted'>('beingDeleted') }
      const wrapper = mount(Input, { props: { label: 'Title', model }, attachTo: document.body })
      const input = wrapper.find('input')
      expect(input.attributes('readonly')).toBeDefined()
      const described = (input.attributes('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ')
      expect(described).toContain('This component is being deleted.')
      expect(described).not.toContain('Deleting…')
    })
  })

  describe('a value the browser filled into the server-rendered input before hydration (#386)', () => {
    type Binding = { kind: 'v-model' } | { kind: 'model' } | { kind: 'field' }

    function inputApp(model: Ref<string>, props: Record<string, unknown>, binding: Binding, writes: string[] = []) {
      const resourceModel = {
        model: {
          get value() {
            return model.value
          },
          set value(next: string) {
            writes.push(next)
            model.value = next
          },
        },
        remoteChange: { value: undefined },
      }
      return createSSRApp(defineComponent({
        setup() {
          provide(fieldGroupKey, { model: () => resourceModel, undo: () => undefined })
          return () => h(Input, {
            label: 'Username',
            name: 'username',
            ...props,
            ...(binding.kind === 'v-model'
              ? {
                  'modelValue': model.value,
                  'onUpdate:modelValue': (value: string) => {
                    writes.push(value)
                    model.value = value
                  },
                }
              : binding.kind === 'model' ? { model: resourceModel } : { field: 'title' }),
          })
        },
      }))
    }

    async function hydrate(initial: string, filled: string | undefined, props: Record<string, unknown> = { autocomplete: 'username' }, binding: Binding = { kind: 'v-model' }) {
      const container = document.createElement('div')
      document.body.appendChild(container)
      container.innerHTML = await renderToString(inputApp(ref(initial), props, binding))
      const input = container.querySelector('input') as HTMLInputElement
      if (filled !== undefined) {
        input.value = filled
      }
      const writes: string[] = []
      const model = ref(initial)
      const app = inputApp(model, props, binding, writes)
      app.mount(container)
      await flushPromises()
      return { input, model, writes, unmount: () => app.unmount() }
    }

    test('is kept for a revealable password too', async () => {
      const { input, model, unmount } = await hydrate('', 'filled-secret', { type: 'password', autocomplete: 'new-password', revealable: true })

      expect(input.value).toBe('filled-secret')
      expect(model.value).toBe('filled-secret')
      unmount()
    })

    test('is kept in the input and written to the model, as a password manager on /login needs', async () => {
      const { input, model, unmount } = await hydrate('', 'autofilled-user')

      expect(input.value).toBe('autofilled-user')
      expect(model.value).toBe('autofilled-user')
      unmount()
    })

    test('is kept for an app\'s v-model password field that sets no autocomplete', async () => {
      const { input, model, unmount } = await hydrate('', 'filled-secret', { type: 'password', name: 'password' })

      expect(input.value).toBe('filled-secret')
      expect(model.value).toBe('filled-secret')
      unmount()
    })

    test('is not read for a v-model field with autocomplete off', async () => {
      const { writes, unmount } = await hydrate('', 'Restored by the browser', { autocomplete: 'off' })

      expect(writes).toEqual([])
      unmount()
    })

    test.each([
      ['bound with :model', { kind: 'model' } as Binding],
      ['bound with field', { kind: 'field' } as Binding],
    ])('a resource field %s never takes a value the browser restored, even with autocomplete', async (_name, binding) => {
      const { input, writes, unmount } = await hydrate('Stored title', 'Restored by the browser', { autocomplete: 'username' }, binding)

      expect(writes).toEqual([])
      expect(input.value).toBe('Stored title')
      unmount()
    })

    test('writes nothing when the input still holds the server-rendered value', async () => {
      const { writes, unmount } = await hydrate('admin', undefined)

      expect(writes).toEqual([])
      unmount()
    })

    test('a client-side mount does not overwrite the model with the empty new input', () => {
      const wrapper = mount(Input, { props: { label: 'Username', autocomplete: 'username', modelValue: 'admin' } })

      expect(wrapper.emitted('update:modelValue')).toBeUndefined()
      expect(wrapper.get('input').element.value).toBe('admin')
    })
  })

  test('name, autocomplete and required reach the native input, for password managers and the browser\'s own check', () => {
    const wrapper = mount(Input, { props: { label: 'Password', type: 'password', name: 'password', autocomplete: 'current-password', required: true, modelValue: '' } })
    const input = wrapper.get('input')

    expect(input.attributes('name')).toBe('password')
    expect(input.attributes('autocomplete')).toBe('current-password')
    expect(input.attributes('type')).toBe('password')
    expect(input.element.required).toBe(true)
  })

  describe('on a page or modal surface', () => {
    function onSurface(props: Record<string, unknown>) {
      return mount(defineComponent({
        setup() {
          provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })
          return () => h(Input, props)
        },
      }), { attachTo: document.body })
    }

    test('invalid is the error line below the field, describes the input and tints the field', async () => {
      const wrapper = onSurface({ label: 'New password', modelValue: 'abc', invalid: 'Use at least 8 characters.' })
      const input = wrapper.get('input')
      const line = wrapper.get('[data-testid="field-error"]')

      expect(line.text()).toBe('Use at least 8 characters.')
      expect(input.attributes('aria-describedby')?.split(' ')).toContain(line.attributes('id'))
      expect(input.attributes('aria-invalid')).toBe('true')
      expect(input.element.parentElement!.classList).toContain('cwa:bg-field-danger')
      expect(wrapper.find('[data-testid="input-invalid"]').exists()).toBe(false)
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('without invalid it has no error line and an untinted fill', async () => {
      const wrapper = onSurface({ label: 'New password', modelValue: 'abc' })

      expect(wrapper.find('[data-testid="field-error"]').exists()).toBe(false)
      expect(wrapper.get('input').element.parentElement!.classList).not.toContain('cwa:bg-field-danger')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a breach message on a field with password rules sits above the rules, and both describe the input (#616)', async () => {
      policyAnswered()
      const wrapper = onSurface({ label: 'New password', type: 'password', modelValue: 'a'.repeat(28), passwordRules: true, invalid: 'This password has appeared in a data breach. Choose a different one.' })
      await rulesAsked()
      const described = wrapper.get('input').attributes('aria-describedby')!.split(' ').map(id => document.getElementById(id)!)

      expect(described.map(element => element.textContent?.trim())).toEqual([
        'This password has appeared in a data breach. Choose a different one.',
        'Done: At least 12 charactersIt will be checked against passwords exposed in data breaches.',
      ])
      expect(wrapper.get('[data-testid="field-error"]').element.compareDocumentPosition(wrapper.get('[data-testid="password-rules"]').element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })

  describe('password rules (#616)', () => {
    test('a password field asked for them lists the rules under it, ticked off as it is typed, and is described by them', async () => {
      const fetch = policyAnswered()
      const wrapper = mount(Input, { props: { 'label': 'New password', 'type': 'password', 'modelValue': '', 'passwordRules': true, 'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }) }, attachTo: document.body })
      await rulesAsked()
      const input = wrapper.get('input')
      const rules = wrapper.get('[data-testid="password-rules"]')

      expect(fetch).toHaveBeenCalledWith('/_/password_policy')
      expect(input.attributes('aria-describedby')?.split(' ')).toContain(rules.element.parentElement!.id)
      expect(rules.get('[data-rule="min-length"]').attributes('data-met')).toBe('false')

      await input.setValue('a'.repeat(12))
      expect(rules.get('[data-rule="min-length"]').attributes('data-met')).toBe('true')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a field bound to a model ticks off the model\'s value', async () => {
      policyAnswered()
      const model = { field: 'plainPassword', model: ref<string | null | undefined>('a'.repeat(12)) } as any
      const wrapper = mount(Input, { props: { label: 'Password', type: 'password', model, passwordRules: true }, attachTo: document.body })
      await rulesAsked()

      expect(wrapper.get('[data-rule="min-length"]').attributes('data-met')).toBe('true')
    })

    test('a field not asked for them never asks the API and lists nothing', async () => {
      const fetch = policyAnswered()
      const wrapper = mount(Input, { props: { label: 'Current password', type: 'password', modelValue: '' }, attachTo: document.body })
      policyAnswered()
      mount(Input, { props: { label: 'New password', type: 'password', modelValue: '', passwordRules: true }, attachTo: document.body })
      await rulesAsked()

      expect(fetch).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="password-rules"]').exists()).toBe(false)
      expect(wrapper.get('input').attributes('aria-describedby')).toBeUndefined()
    })

    test('while the rules can\'t be read the field is described by nothing that is missing', async () => {
      cwa.current = {
        services: new CwaServices(),
        cwaFetch: {
          fetch: vi.fn(async () => {
            throw new Error('offline')
          }),
        },
      }
      const wrapper = mount(Input, { props: { label: 'New password', type: 'password', modelValue: '', passwordRules: true }, attachTo: document.body })
      await rulesAsked()

      expect(wrapper.find('[data-testid="password-rules"]').exists()).toBe(false)
      const described = wrapper.get('input').attributes('aria-describedby')?.split(' ') ?? []
      described.forEach(id => expect(document.getElementById(id)).not.toBeNull())
      expect(await axe(document.body)).toHaveNoViolations()
    })
  })

  test('disabled, it takes the shared disabled look', () => {
    const look = (disabled: boolean) => {
      const input = mount(Input, { props: { label: 'Website', modelValue: '', placeholder: 'https://your-site-domain.com', disabled } }).get('input').element
      return { box: [...input.parentElement!.classList], input: [...input.classList] }
    }
    const disabled = look(true)
    const enabled = look(false)

    expect(disabled.box).toEqual(expect.arrayContaining(fieldDisabled.split(' ')))
    expect(disabled.input).toContain(placeholderLook(true))
    expect(enabled.box.filter(name => fieldDisabled.split(' ').includes(name))).toEqual([])
    expect(enabled.input).toContain(placeholderLook(false))
  })
})
