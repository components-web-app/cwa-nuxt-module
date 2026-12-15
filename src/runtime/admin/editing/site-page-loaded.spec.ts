import { describe, expect, test, vi } from 'vitest'
import { computed } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { sitePageLoaded } from './site-page-loaded'
import type Cwa from '#cwa/cwa'
import { CwaResourceApiStatuses } from '#cwa/storage/stores/resources/state'

const PAGE_IRI = '/_/pages/home'

function route({ matched = true, fetch }: { matched?: boolean, fetch?: unknown } = {}) {
  return {
    path: '/',
    params: {},
    matched: matched ? [{}] : [],
    meta: fetch === undefined ? {} : { cwa: { fetch } },
  } as unknown as RouteLocationNormalizedLoaded
}

function buildCwa(resource: unknown, followsRedirect = true) {
  return {
    resources: { getResource: vi.fn(() => computed(() => resource)) },
    followsRedirect: vi.fn(() => followsRedirect),
  } as unknown as Cwa
}

const loaded = (data: Record<string, unknown> = {}) => ({ apiState: { status: CwaResourceApiStatuses.SUCCESS }, data })

describe('sitePageLoaded', () => {
  test('a page outside CWA counts as loaded without reading the store', () => {
    const $cwa = buildCwa(undefined)

    expect(sitePageLoaded($cwa, route({ fetch: false }))).toBe(true)
    expect($cwa.resources.getResource).not.toHaveBeenCalled()
  })

  test('a CWA page counts once its primary resource loaded', () => {
    const $cwa = buildCwa(loaded())

    expect(sitePageLoaded($cwa, route({ fetch: { iri: PAGE_IRI } }))).toBe(true)
    expect($cwa.resources.getResource).toHaveBeenCalledWith(PAGE_IRI)
  })

  test('a URL no page matches is a CWA page', () => {
    expect(sitePageLoaded(buildCwa(undefined), route({ matched: false }))).toBe(false)
  })

  test.each([
    ['not in the store', undefined],
    ['still loading', { apiState: { status: CwaResourceApiStatuses.IN_PROGRESS }, data: {} }],
    ['failed', { apiState: { status: CwaResourceApiStatuses.ERROR }, data: {} }],
  ])('a CWA page whose primary resource is %s has not loaded', (_, resource) => {
    expect(sitePageLoaded(buildCwa(resource), route({ fetch: true }))).toBe(false)
  })

  test('a redirect being followed has not loaded', () => {
    const $cwa = buildCwa(loaded({ redirectPath: '/elsewhere' }))

    expect(sitePageLoaded($cwa, route({ fetch: true }))).toBe(false)
    expect($cwa.followsRedirect).toHaveBeenCalledWith({ redirectPath: '/elsewhere' })
  })

  test('a redirect that is not followed while editing has loaded', () => {
    expect(sitePageLoaded(buildCwa(loaded({ redirectPath: '/elsewhere' }), false), route({ fetch: true }))).toBe(true)
  })
})
