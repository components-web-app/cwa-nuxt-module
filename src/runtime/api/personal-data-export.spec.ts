import { afterEach, describe, expect, test, vi } from 'vitest'
import { exportFileName, exportRefusal, requestPersonalDataExport, saveFile, truncatedLists, truncatedMessage } from './personal-data-export'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const now = new Date(2026, 11, 9, 23, 30)

function fail(statusCode?: number, data?: unknown) {
  return Object.assign(new Error('failed'), { statusCode, data })
}

describe('the file name (api-components-bundle#662)', () => {
  test.each([
    ['attachment; filename=personal-data-0b6f.json', 'personal-data-0b6f.json'],
    ['attachment; filename="personal data.json"', 'personal data.json'],
    ['attachment; filename="say \\"hi\\".json"', 'say "hi".json'],
    ['attachment; filename="fallback.json"; filename*=UTF-8\'\'donn%C3%A9es.json', 'données.json'],
    ['attachment; filename="../../etc/passwd"', 'passwd'],
  ])('comes from Content-Disposition: %s', (disposition, name) => {
    expect(exportFileName(disposition, now)).toBe(name)
  })

  test('a name that is not valid percent-encoding falls back to the plain filename', () => {
    expect(exportFileName('attachment; filename="plain.json"; filename*=UTF-8\'\'bad%E0.json', now)).toBe('plain.json')
  })

  test('the fallback is the date on the editor\'s computer, never the UTC date', () => {
    const zone = process.env.TZ
    process.env.TZ = 'Pacific/Auckland'
    try {
      expect(exportFileName(null, new Date('2026-12-09T12:30:00Z'))).toBe('cwa-data-2026-12-10.json')
    }
    finally {
      process.env.TZ = zone
    }
  })

  test.each([null, undefined, '', 'attachment', 'attachment; filename=""'])('falls back to cwa-data and the local date without a name: %s', (disposition) => {
    expect(exportFileName(disposition, now)).toBe('cwa-data-2026-12-09.json')
  })
})

describe('cut lists', () => {
  test('names each list the API says it cut, in the export\'s order', () => {
    expect(truncatedLists({ truncated: { changeHistory: true, sessions: true, auditLog: false } })).toEqual(['sessions', 'change history'])
    expect(truncatedLists({ truncated: { sessions: false, auditLog: false, changeHistory: false } })).toEqual([])
    expect(truncatedLists({ truncated: { auditLog: 'yes' } })).toEqual([])
    expect(truncatedLists(null)).toEqual([])
    expect(truncatedLists({})).toEqual([])
  })

  test('says the file holds only the latest 10,000 entries of each', () => {
    expect(truncatedMessage(['security log'])).toBe('The file holds only the latest 10,000 entries of the security log.')
    expect(truncatedMessage(['sessions', 'security log', 'change history'])).toBe('The file holds only the latest 10,000 entries of the sessions, security log and change history.')
  })
})

describe('the request', () => {
  function api(answer: unknown, disposition: string | null = 'attachment; filename=personal-data-1.json') {
    const raw = vi.fn(async () => ({ _data: answer, headers: new Headers(disposition ? { 'content-disposition': disposition } : {}) }))
    return { raw, $cwa: { cwaFetch: { fetch: Object.assign(vi.fn(), { raw }) } } as never }
  }

  test('your own export is a JSON POST to /me/export with the password and code, never retried', async () => {
    const data = { exportedAt: '2026-12-09T10:00:00+00:00', truncated: { sessions: false, auditLog: true, changeHistory: false } }
    const { raw, $cwa } = api(data)
    const file = await requestPersonalDataExport($cwa, { password: 'secret', twoFactorCode: '123456' }, undefined, now)
    expect(raw).toHaveBeenCalledWith('/me/export', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: { password: 'secret', twoFactorCode: '123456' }, retry: 0 }))
    expect(file).toEqual({ name: 'personal-data-1.json', text: `${JSON.stringify(data, null, 2)}\n`, truncated: ['security log'] })
  })

  test('another user\'s goes to /users/{id}/export, and an empty password or a missing code is left out', async () => {
    const { raw, $cwa } = api({}, null)
    const file = await requestPersonalDataExport($cwa, { password: '' }, '/_api/users/0b6f', now)
    expect(raw).toHaveBeenCalledWith('/users/0b6f/export', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }))
    expect(file.name).toBe('cwa-data-2026-12-09.json')
  })
})

test('saving makes a JSON blob, clicks a download link named after the file, and revokes the address afterwards', () => {
  vi.useFakeTimers()
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:export')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
  const clicked: [string, string | null, boolean][] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push([this.download, this.getAttribute('href'), this.isConnected])
  })

  saveFile({ name: 'personal-data-1.json', text: '{}\n' })

  expect(createObjectURL.mock.calls[0]![0].type).toBe('application/json;charset=utf-8')
  expect(clicked).toEqual([['personal-data-1.json', 'blob:export', true]])
  expect(document.querySelector('a[download]')).toBeNull()
  expect(revokeObjectURL).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:export')
  vi.unstubAllGlobals()
})

describe('refusals in words', () => {
  test.each([
    [fail(403, { reason: 'user_admin_required', detail: 'Only a user admin can export a user\'s data.' }), 'Only a user admin can download another user\'s data.'],
    [fail(403, { reason: 'cannot_manage_user', detail: 'You cannot manage this user.' }), 'You can\'t manage this user, so you can\'t download their data.'],
    [fail(404, { detail: 'Not Found' }), 'This user wasn\'t found. They may have been deleted.'],
    [fail(401, { detail: 'Sign in to export your data.' }), 'Your sign-in has expired. Sign in again.'],
    [fail(415, { detail: 'The content type must be application/json.' }), 'The site couldn\'t prepare the file. Try again.'],
    [fail(403, { reason: 'cross_site', detail: 'A cross-site request to this endpoint must send a JSON content type.' }), 'The site couldn\'t prepare the file. Try again.'],
    [fail(500), 'The site couldn\'t prepare the file. Try again.'],
    [fail(), 'You\'re offline, or the site didn\'t answer. Check your connection, then try again.'],
  ])('%#', (error, message) => {
    expect(exportRefusal(error)).toBe(message)
  })
})
