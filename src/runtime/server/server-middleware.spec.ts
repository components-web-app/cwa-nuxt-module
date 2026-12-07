// @vitest-environment node

import { describe, expect, test, vi, beforeEach } from 'vitest'

const mockParseCookies = vi.fn()
const mockGetRequestURL = vi.fn()
const mockGetRequestHeader = vi.fn()
const mockIsAdmin = vi.fn()
const mockJwtDecode = vi.fn()
const mockUpdateSiteConfig = vi.fn()
const mockResolveConfigEventHandler = vi.fn()
const mockResolvedConfigToSiteConfig = vi.fn(c => c)
const mockFallbackSiteConfig = vi.fn(() => ({ siteName: 'Silverback Publishing', maintenanceModeEnabled: true }))

vi.mock('h3', () => ({
  defineEventHandler: (fn: any) => fn,
  parseCookies: (...args: any[]) => mockParseCookies(...args),
  getRequestURL: (...args: any[]) => mockGetRequestURL(...args),
  getRequestHeader: (...args: any[]) => mockGetRequestHeader(...args),
  createError: (opts: any) => {
    const err = new Error(opts.statusMessage) as any
    err.statusCode = opts.statusCode
    err.statusMessage = opts.statusMessage
    return err
  },
}))

vi.mock('jwt-decode', () => ({
  jwtDecode: (...args: any[]) => mockJwtDecode(...args),
}))

vi.mock('#cwa/composables/useCwaSiteConfig', () => ({
  default: () => ({ resolvedConfigToSiteConfig: mockResolvedConfigToSiteConfig }),
}))

vi.mock('#site-config/server/composables', () => ({
  updateSiteConfig: (...args: any[]) => mockUpdateSiteConfig(...args),
}))

vi.mock('#cwa/server/useFetcher', () => ({
  resolveConfigEventHandler: (...args: any[]) => mockResolveConfigEventHandler(...args),
  fallbackSiteConfig: () => mockFallbackSiteConfig(),
}))

vi.mock('#cwa/server/login-path', () => ({ loginPath: '/sign-in' }))

vi.mock('#cwa/server/is-admin', async importOriginal => ({
  ...await importOriginal<typeof import('./is-admin')>(),
  isAdmin: (...args: any[]) => mockIsAdmin(...args),
}))

const importHandler = async () => (await import('./server-middleware')).default

const createEvent = (overrides: Partial<{ path: string, context: any }> = {}) => ({
  path: overrides.path ?? '/',
  context: overrides.context ?? {},
})

const validAdminToken = () => ({ roles: ['ROLE_ADMIN'], exp: Math.floor(Date.now() / 1e3) + 3600 })

describe('server-middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolvedConfigToSiteConfig.mockImplementation(c => c)
    mockIsAdmin.mockResolvedValue(true)
    mockGetRequestHeader.mockReturnValue('cwa_auth=1; api_component=token')
  })

  test.each(['/_cwa/healthcheck', '/_cwa/readiness'])('does not ask the API for the site config on %s', async (path) => {
    const handler = await importHandler()

    await expect(handler(createEvent({ path }))).resolves.toBeUndefined()
    expect(mockResolveConfigEventHandler).not.toHaveBeenCalled()
  })

  test('ignores a query string when matching an operational path', async () => {
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/_cwa/healthcheck?probe=1' }))).resolves.toBeUndefined()
    expect(mockResolveConfigEventHandler).not.toHaveBeenCalled()
  })

  test('does not enforce maintenance mode on an operational path', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/_cwa/readiness' }))).resolves.toBeUndefined()
    expect(mockUpdateSiteConfig).not.toHaveBeenCalled()
  })

  test.each(['/about', '/_cwa/pages'])('still resolves the site config for %s', async (path) => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: false })
    const handler = await importHandler()

    await handler(createEvent({ path }))

    expect(mockResolveConfigEventHandler).toHaveBeenCalled()
  })

  test('when the API site config cannot be fetched, the site config falls back to the app\'s, so the title never shows %siteName, maintenance mode is not enforced, and the page is marked unstorable', async () => {
    mockResolveConfigEventHandler.mockResolvedValue(undefined)
    const handler = await importHandler()
    const e = createEvent()

    await expect(handler(e)).resolves.toBeUndefined()
    expect(mockUpdateSiteConfig).toHaveBeenCalledWith(e, { siteName: 'Silverback Publishing', maintenanceModeEnabled: true })
    expect(e.context.cwaSiteConfigUnavailable).toBe(true)
  })

  test('a fetched site config leaves the page storable', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: false })
    const handler = await importHandler()
    const e = createEvent()

    await handler(e)
    expect(e.context.cwaSiteConfigUnavailable).toBeUndefined()
  })

  test('updates site config and returns when maintenance disabled', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: false })
    const handler = await importHandler()
    const e = createEvent()

    await expect(handler(e)).resolves.toBeUndefined()
    expect(mockUpdateSiteConfig).toHaveBeenCalledWith(e, { maintenanceModeEnabled: false })
  })

  test('skips maintenance checks when context.skipMaintenanceChecks is true', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    const handler = await importHandler()

    await expect(handler(createEvent({ context: { skipMaintenanceChecks: true } }))).resolves.toBeUndefined()
    expect(mockParseCookies).not.toHaveBeenCalled()
  })

  test.each(['/sitemap.xml', '/sitemap_index.xml', '/robots.txt'])('skips maintenance checks for allowed path %s', async (path) => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    const handler = await importHandler()

    await expect(handler(createEvent({ path }))).resolves.toBeUndefined()
    expect(mockParseCookies).not.toHaveBeenCalled()
  })

  test('skips maintenance checks for __sitemap__ regex path', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/__sitemap__/cwa-urls' }))).resolves.toBeUndefined()
    expect(mockParseCookies).not.toHaveBeenCalled()
  })

  test('throws 503 when maintenance enabled and no auth cookies', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({})
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test('throws 503 when cwa_auth cookie is not "1"', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '0', api_component: 'token' })
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
    expect(mockJwtDecode).not.toHaveBeenCalled()
  })

  test('bypasses maintenance for valid admin JWT', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue(validAdminToken())
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).resolves.toBeUndefined()
    expect(mockGetRequestURL).not.toHaveBeenCalled()
    expect(mockIsAdmin).toHaveBeenCalledWith('cwa_auth=1; api_component=token', 3000)
  })

  test.each([['ROLE_SUPER_ADMIN'], ['ROLE_ADMIN'], ['ROLE_CMS_ADMIN']])('asks the API for a token storing %s, since a token holds the stored roles, not the ones they reach (bundle #611)', async (role) => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue({ roles: [role, 'ROLE_USER'], exp: Math.floor(Date.now() / 1e3) + 3600 })
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).resolves.toBeUndefined()
    expect(mockIsAdmin).toHaveBeenCalled()
  })

  test('throws 503 when the JWT claims admin but the API does not confirm it', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'forged-token' })
    mockJwtDecode.mockReturnValue(validAdminToken())
    mockIsAdmin.mockResolvedValue(false)
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
    expect(mockIsAdmin).toHaveBeenCalled()
  })

  test.each([
    ['there are no auth cookies', {}],
    ['cwa_auth is not "1"', { cwa_auth: '0', api_component: 'token' }],
    ['there is no token', { cwa_auth: '1' }],
  ])('does not ask the API when %s', async (_name, cookies) => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue(cookies)
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
    expect(mockIsAdmin).not.toHaveBeenCalled()
  })

  test.each([
    ['the token has no admin role', { roles: ['ROLE_USER'], exp: Math.floor(Date.now() / 1e3) + 3600 }],
    ['the token is a user admin\'s, who cannot edit content', { roles: ['ROLE_USER_ADMIN', 'ROLE_USER'], exp: Math.floor(Date.now() / 1e3) + 3600 }],
    ['the token has no roles', { exp: Math.floor(Date.now() / 1e3) + 3600 }],
    ['the token has no exp', { roles: ['ROLE_ADMIN'] }],
    ['the token has expired', { roles: ['ROLE_ADMIN'], exp: Math.floor(Date.now() / 1e3) - 10 }],
  ])('does not ask the API when %s', async (_name, decoded) => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue(decoded)
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
    expect(mockIsAdmin).not.toHaveBeenCalled()
  })

  test('throws 503 when JWT has no admin role', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue({ roles: ['ROLE_USER'], exp: Math.floor(Date.now() / 1e3) + 3600 })
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test('throws 503 when JWT roles missing or not an array', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue({ exp: Math.floor(Date.now() / 1e3) + 3600 })
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test('throws 503 when JWT has no exp', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue({ roles: ['ROLE_ADMIN'] })
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test('throws 503 when JWT is expired', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'token' })
    mockJwtDecode.mockReturnValue({ roles: ['ROLE_ADMIN'], exp: Math.floor(Date.now() / 1e3) - 10 })
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test('throws 503 when jwtDecode throws', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({ cwa_auth: '1', api_component: 'bad-token' })
    mockJwtDecode.mockImplementation(() => {
      throw new Error('invalid')
    })
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/some-page'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/some-page' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test.each(['/__nuxt_error', '/sign-in'])('does not throw for allowed path %s during maintenance', async (pathname) => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({})
    mockGetRequestURL.mockReturnValue(new URL(`https://example.com${pathname}`))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: pathname }))).resolves.toBeUndefined()
  })

  test('blocks /login during maintenance once the login page has moved', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({})
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/login'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/login' }))).rejects.toMatchObject({ statusCode: 503 })
  })

  test('does not throw for /_cwa paths during maintenance', async () => {
    mockResolveConfigEventHandler.mockResolvedValue({ maintenanceModeEnabled: true })
    mockParseCookies.mockReturnValue({})
    mockGetRequestURL.mockReturnValue(new URL('https://example.com/_cwa/healthcheck'))
    const handler = await importHandler()

    await expect(handler(createEvent({ path: '/_cwa/healthcheck' }))).resolves.toBeUndefined()
  })
})
