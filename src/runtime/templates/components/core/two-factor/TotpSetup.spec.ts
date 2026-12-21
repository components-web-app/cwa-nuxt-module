// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { encode } from 'uqr'
import { axe } from '../../../../../../test/utils/axe'
import { announceKey } from '../ui/field-keys'
import TotpSetup from './TotpSetup.vue'
import TotpQr from './TotpQr.vue'
import RecoveryCodes from './RecoveryCodes.vue'

const URI = 'otpauth://totp/Example:admin?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=Example'

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('the authenticator setup (#657)', () => {
  test('draws the otpauth address as a QR code in the page, with the quiet zone scanners need', () => {
    const wrapper = mount(TotpQr, { props: { value: URI } })
    const { size, data } = encode(URI, { ecc: 'M', border: 0 })
    expect(wrapper.get('svg').attributes('viewBox')).toBe(`0 0 ${size + 8} ${size + 8}`)
    expect(wrapper.get('svg').attributes('role')).toBe('img')
    expect(wrapper.get('svg').attributes('aria-label')).toBe('QR code for your authenticator app')
    const dark = data.flat().filter(Boolean).length
    expect(wrapper.get('path').attributes('d')!.match(/M/g)).toHaveLength(dark)
    expect(wrapper.get('path').attributes('d')).toContain(`M${data[0]!.indexOf(true) + 4} 4h1v1h-1z`)
  })

  test('keeps Copy key beside the key on a narrow screen: the key wraps inside its own box and the row never wraps', () => {
    const wrapper = mount(TotpSetup, { props: { otpauthUri: URI } })
    const key = wrapper.get('[data-testid="totp-secret"]')
    const row = key.element.parentElement!
    const copy = wrapper.get('button[aria-label="Copy key"]')
    expect(row.classList).not.toContain('cwa:flex-wrap')
    expect(row.classList).toContain('cwa:items-start')
    expect(key.classes()).toEqual(expect.arrayContaining(['cwa:min-w-0', 'cwa:break-all']))
    expect(copy.element.parentElement === row ? copy.classes() : [...copy.element.parentElement!.classList]).toContain('cwa:shrink-0')
  })

  test('shows the key for manual entry in groups of four, copies it whole, and asks for the first code', async () => {
    const announce = vi.fn()
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const wrapper = mount(TotpSetup, { props: { otpauthUri: URI }, global: { provide: { [announceKey as symbol]: announce } }, attachTo: document.body })
    await flushPromises()
    expect(wrapper.get('[data-testid="totp-secret"]').text()).toBe('JBSW Y3DP EHPK 3PXP JBSW Y3DP')
    await wrapper.get('button[aria-label="Copy key"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('JBSWY3DPEHPK3PXPJBSWY3DP')
    expect(announce).toHaveBeenCalledWith('Key copied')
    const input = wrapper.get('input[name="code"]')
    expect(input.attributes('autocomplete')).toBe('one-time-code')
    expect(input.attributes('inputmode')).toBe('numeric')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a refused code is shown on the field', async () => {
    mount(TotpSetup, { props: { otpauthUri: URI, invalid: 'That code is not valid. Enter the code your authenticator app shows now.' }, attachTo: document.body })
    await flushPromises()
    expect(document.body.textContent).toContain('That code is not valid. Enter the code your authenticator app shows now.')
    expect(document.querySelector('input[name="code"]')!.getAttribute('aria-invalid')).toBe('true')
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('the recovery codes (#657)', () => {
  const codes = ['AAAA-BBBB', 'CCCC-DDDD', 'EEEE-FFFF']

  test('lists every code once, copies them one a line, shows a tick and announces it', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    vi.useFakeTimers()
    const wrapper = mount(RecoveryCodes, { props: { codes, site: 'example.com' }, attachTo: document.body })
    expect(wrapper.findAll('[data-testid="recovery-code"]').map(item => item.text())).toEqual(codes)
    await wrapper.get('[data-testid="recovery-codes-copy"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="recovery-codes-copy"] [data-glyph="saved"]').exists()).toBe(true)
    await vi.runAllTimersAsync()
    expect(writeText).toHaveBeenCalledWith('AAAA-BBBB\nCCCC-DDDD\nEEEE-FFFF')
    expect(wrapper.get('[data-testid="recovery-codes-announcer"]').text()).toBe('Recovery codes copied')
    vi.useRealTimers()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('downloads them as a .txt named after the site, with the file text', async () => {
    const blobs: Blob[] = []
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: (blob: Blob) => {
      blobs.push(blob)
      return 'blob:codes'
    }, revokeObjectURL: vi.fn() }))
    const clicked: { download: string, href: string }[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href })
    })
    const wrapper = mount(RecoveryCodes, { props: { codes, site: 'www.example.com:8443' }, attachTo: document.body })
    await wrapper.get('[data-testid="recovery-codes-download"]').trigger('click')
    expect(clicked).toEqual([{ download: 'recovery-codes-www.example.com-8443.txt', href: 'blob:codes' }])
    expect(blobs[0]!.type).toBe('text/plain;charset=utf-8')
    expect(await blobs[0]!.text()).toContain('AAAA-BBBB\nCCCC-DDDD\nEEEE-FFFF\n')
    expect(document.querySelector('a[download]')).toBeNull()
    click.mockRestore()
  })
})
