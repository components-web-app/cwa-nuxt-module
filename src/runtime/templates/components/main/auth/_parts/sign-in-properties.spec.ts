// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../../../test/utils/axe'
import { kitColourTokens } from '../../../../../../tailwind/kit-tokens'
import LoginPage from '../LoginPage.vue'
import SsoSignIn from '../../../core/sso/SsoSignIn.vue'

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => ({ cwaFetch: { fetch } }) }))

const signInCss = readFileSync(resolve(__dirname, 'sign-in.css'), 'utf8')
const KIT = '--cwa-' + 'color-'
const compiledCss = readFileSync(resolve(__dirname, '../../../../assets/cwa.css'), 'utf8')
const themeValue = (name: string) => new RegExp(`${name}: ([^;]+);`).exec(compiledCss)![1]!
const POPOVER_SHADOW = themeValue('--cwa-shadow-popover')
const KIT_WHITE = themeValue(`${'--cwa-' + 'color-'}white`)
const kit = (name: string) => {
  const value = kitColourTokens.find(token => token.name === name)!.dark
  return typeof value === 'string' ? value : ''
}

const SITE = {
  'surface': '#fffdf8',
  'text': '#2b1d12',
  'text-muted': '#6b5443',
  'field': '#f1e9df',
  'field-hover': '#e8ddd0',
  'accent': '#7a1f2b',
  'accent-hover': '#5e1721',
  'on-accent': '#fef3c7',
  'border': '#e4d8c9',
  'radius': '14px',
  'shadow': '0 2px 6px rgb(43 29 18 / 0.1)',
  'font': 'Georgia',
}

let styles: HTMLStyleElement[] = []

function addStyle(css: string) {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  styles.push(style)
}

beforeEach(() => {
  fetch.mockReset().mockResolvedValue({ providers: [{ id: 'google', name: 'Google', preset: 'google', startUrl: 'https://api.example.com/sso/google/start' }] })
  const tokens = kitColourTokens.flatMap(({ name, dark }) => typeof dark === 'string' ? [`${KIT}${name}: ${dark};`] : [])
  addStyle(`:root { ${tokens.join(' ')} ${KIT}white: ${KIT_WHITE}; --cwa-shadow-popover: ${POPOVER_SHADOW}; } .site { font-family: Avenir; }`)
  addStyle(signInCss)
})

afterEach(() => {
  styles.forEach(style => style.remove())
  styles = []
  document.body.innerHTML = ''
})

async function mountCard(siteStyle = '', cardAttrs: Record<string, unknown> = {}) {
  const site = document.createElement('div')
  site.className = 'site'
  site.setAttribute('style', siteStyle)
  document.body.append(site)
  const wrapper = mount(LoginPage, {
    props: { submitButtonText: 'Sign in', submitting: false, modelValue: { username: '', password: '' } },
    attrs: cardAttrs,
    slots: { after: () => h(SsoSignIn, { redirect: '/' }) },
    global: { stubs: { NuxtLink: RouterLinkStub, CwaLogo: { render: () => h('svg') } } },
    attachTo: site,
  })
  await flushPromises()
  return wrapper
}

const card = () => document.querySelector<HTMLElement>('[data-testid="auth-card"]')!
function token(element: Element, name: string) {
  const probe = document.createElement('i')
  probe.style.setProperty('color', `var(${KIT}${name})`)
  element.append(probe)
  const value = getComputedStyle(probe).color
  probe.remove()
  return value
}
const withClass = (utility: string) => [...card().querySelectorAll('*')].find(element => element.getAttribute('class')?.split(/\s+/).includes(utility))!
const parts = () => ({
  heading: card().querySelector('h1')!,
  field: withClass('cwa:bg-field'),
  input: card().querySelector('input[name="username"]')!,
  link: withClass('cwa:text-fg-muted'),
  submit: card().querySelector('button[type="submit"]')!,
  divider: withClass('cwa:before:bg-line'),
})
const siteStyle = (values: Record<string, string>) => Object.entries(values).map(([name, value]) => `--cwa-sign-in-${name}: ${value}`).join('; ')

describe('the sign-in card\'s CSS custom properties', () => {
  test('unset, the card looks as the kit draws it: the kit\'s colours, its popover shadow, square corners and the site\'s font', async () => {
    await mountCard()
    const style = getComputedStyle(card())
    expect(token(card(), 'surface')).toBe(kit('surface'))
    expect(token(card(), 'fg')).toBe(kit('fg'))
    expect(style.borderRadius).toBe('0px')
    expect(style.boxShadow).toBe(POPOVER_SHADOW)
    expect(style.fontFamily).toBe('Avenir')
    const { heading, field, input, link, submit, divider } = parts()
    expect(token(heading, 'fg')).toBe(kit('fg'))
    expect(token(field, 'field')).toBe(kit('field'))
    expect(token(field, 'field-hover')).toBe(kit('field-hover'))
    expect(token(input, 'muted-on-field')).toBe(kit('muted-on-field'))
    expect(token(link, 'fg-muted')).toBe(kit('fg-muted'))
    expect(token(link, 'fg-secondary')).toBe(kit('fg-secondary'))
    expect(token(submit, 'accent')).toBe(kit('accent'))
    expect(token(submit, 'accent-hover')).toBe(kit('accent-hover'))
    expect(token(submit, 'accent-fg')).toBe(kit('accent-fg'))
    expect(token(submit, 'white')).toBe(KIT_WHITE)
    expect(token(divider, 'line')).toBe(kit('line'))
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test.each([
    ['set on any ancestor', (values: Record<string, string>) => [siteStyle(values), {}] as const],
    ['set on the card through its class or style', (values: Record<string, string>) => ['', { style: siteStyle(values) }] as const],
  ])('each property reaches its part of the card when %s', async (_where, place) => {
    const [ancestor, attrs] = place(SITE)
    await mountCard(ancestor, attrs)
    const style = getComputedStyle(card())
    expect(card().classList).toContain('cwa:bg-surface')
    expect(card().classList).toContain('cwa:text-fg')
    expect(token(card(), 'surface')).toBe(SITE.surface)
    expect(token(card(), 'fg')).toBe(SITE.text)
    expect(style.borderRadius).toBe(SITE.radius)
    expect(style.boxShadow).toBe(SITE.shadow)
    expect(style.fontFamily).toBe(SITE.font)
    const { heading, field, input, link, submit, divider } = parts()
    expect(token(heading, 'fg')).toBe(SITE.text)
    expect(token(heading, 'surface')).toBe(SITE.surface)
    expect(token(field, 'field')).toBe(SITE.field)
    expect(token(field, 'field-hover')).toBe(SITE['field-hover'])
    expect(token(input, 'muted-on-field')).toBe(SITE['text-muted'])
    expect(token(link, 'fg-muted')).toBe(SITE['text-muted'])
    expect(token(link, 'fg-secondary')).toBe(SITE['text-muted'])
    expect(token(submit, 'accent')).toBe(SITE.accent)
    expect(token(submit, 'accent-hover')).toBe(SITE['accent-hover'])
    expect(token(submit, 'accent-fg')).toBe(SITE.accent)
    expect(token(submit, 'white')).toBe(SITE['on-accent'])
    expect(token(link, 'white')).toBe(KIT_WHITE)
    expect(token(divider, 'line')).toBe(SITE.border)
  })

  test('the kit\'s own token names set around the card no longer change it: only the sign-in properties are the contract', async () => {
    await mountCard(`${KIT}field: #123456; ${KIT}accent: #654321; ${KIT}surface: #abcdef`)
    expect(token(card(), 'surface')).toBe(kit('surface'))
    expect(token(parts().field, 'field')).toBe(kit('field'))
    expect(token(parts().submit, 'accent')).toBe(kit('accent'))
  })
})
