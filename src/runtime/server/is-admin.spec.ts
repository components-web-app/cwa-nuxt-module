// @vitest-environment node

import { describe, expect, test, vi, beforeEach } from 'vitest'

const mockFetcher = vi.fn()

vi.mock('./api-fetcher', () => ({
  createApiFetcher: () => ({ fetcher: mockFetcher }),
}))

const importIsAdmin = async () => (await import('./is-admin')).isAdmin

describe('isAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('does not call the API without a cookie', async () => {
    const isAdmin = await importIsAdmin()

    await expect(isAdmin(undefined, 3000)).resolves.toBe(false)
    expect(mockFetcher).not.toHaveBeenCalled()
  })

  test.each([
    ['ROLE_SUPER_ADMIN', 'ROLE_ADMIN', 'ROLE_USER_ADMIN', 'ROLE_ALLOWED_TO_SWITCH', 'ROLE_CMS_ADMIN', 'ROLE_USER'],
    ['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'],
    ['ROLE_CMS_ADMIN', 'ROLE_USER'],
  ])('lets a content admin past maintenance, from the roles /me reaches %s (bundle #611)', async (...roles) => {
    mockFetcher.mockResolvedValue({ roles })
    const isAdmin = await importIsAdmin()

    await expect(isAdmin('api_component=jwt', 3000)).resolves.toBe(true)
  })

  test('forwards the cookie and the timeout to the API', async () => {
    mockFetcher.mockResolvedValue({ roles: ['ROLE_ADMIN'] })
    const isAdmin = await importIsAdmin()

    await isAdmin('api_component=jwt; cwa_auth=1', 1234)

    expect(mockFetcher).toHaveBeenCalledWith('/me', { headers: { cookie: 'api_component=jwt; cwa_auth=1' }, timeout: 1234 })
  })

  test.each([
    ['a user without an admin role', { roles: ['ROLE_USER'] }],
    ['a user admin who cannot edit content', { roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] }],
    ['a response with no roles', {}],
    ['a response whose roles are not an array', { roles: 'ROLE_ADMIN' }],
  ])('refuses %s', async (_name, user) => {
    mockFetcher.mockResolvedValue(user)
    const isAdmin = await importIsAdmin()

    await expect(isAdmin('api_component=jwt', 3000)).resolves.toBe(false)
  })

  test('refuses when the API request fails', async () => {
    mockFetcher.mockRejectedValue(new Error('timeout'))
    const isAdmin = await importIsAdmin()

    await expect(isAdmin('api_component=jwt', 3000)).resolves.toBe(false)
  })
})

describe('canEdit, the maintenance bypass for anyone who edits content (#634)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test.each([
    [['ROLE_CMS_EDITOR', 'ROLE_USER']],
    [['ROLE_CMS_ADMIN', 'ROLE_CMS_EDITOR', 'ROLE_USER']],
  ])('lets %j past maintenance', async (roles) => {
    mockFetcher.mockResolvedValue({ roles })
    const { canEdit } = await import('./is-admin')

    await expect(canEdit('api_component=jwt', 3000)).resolves.toBe(true)
  })

  test.each([
    [{ roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] }],
    [{}],
  ])('refuses %j', async (user) => {
    mockFetcher.mockResolvedValue(user)
    const { canEdit } = await import('./is-admin')

    await expect(canEdit('api_component=jwt', 3000)).resolves.toBe(false)
  })

  test('a content editor is not a content admin, so cannot warm the page cache', async () => {
    mockFetcher.mockResolvedValue({ roles: ['ROLE_CMS_EDITOR', 'ROLE_USER'] })
    const isAdmin = await importIsAdmin()

    await expect(isAdmin('api_component=jwt', 3000)).resolves.toBe(false)
  })

  test('the token pre-filter takes a stored editor role', async () => {
    const { ADMIN_TOKEN_ROLES } = await import('./is-admin')

    expect(ADMIN_TOKEN_ROLES).toContain('ROLE_CMS_EDITOR')
  })
})
