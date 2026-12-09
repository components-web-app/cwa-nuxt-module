import { afterEach, beforeEach, describe, test, expect } from 'vitest'
import {
  getRouteLiveState,
  getRouteOwnLiveState,
  isRouteGatedByAncestor,
  routeLiveStateLabel,
  routePublicationFromResource,
  routeReachableAt,
  routeStatus,
  inheritedRouteEnd,
} from './route-publication'
import { formatDateTime } from './date-time-input'

const now = new Date('2026-09-20T12:00:00.000Z')
const future = '2999-01-01T00:00:00+00:00'
const past = '2020-01-01T00:00:00+00:00'

describe('a route own go-live date', () => {
  test('a route with no go-live date is a draft nobody can see', () => {
    expect(getRouteOwnLiveState({ liveAt: null }, now)).toBe('draft')
  })

  test('an admin response that omits the key is the same draft, because the API omits nulls', () => {
    expect(getRouteOwnLiveState({}, now)).toBe('draft')
  })

  test('a go-live date in the future is scheduled and not yet live', () => {
    expect(getRouteOwnLiveState({ liveAt: future }, now)).toBe('scheduled')
  })

  test('a go-live date in the past is live', () => {
    expect(getRouteOwnLiveState({ liveAt: past }, now)).toBe('live')
  })

  test('a go-live date of exactly now is live, matching the API predicate', () => {
    expect(getRouteOwnLiveState({ liveAt: now.toISOString() }, now)).toBe('live')
  })

  test('an undefined resource is treated as a draft rather than throwing', () => {
    expect(getRouteOwnLiveState(undefined, now)).toBe('draft')
  })

  test('the route own state ignores an ancestor holding the page back', () => {
    expect(getRouteOwnLiveState({ liveAt: past, effectiveLiveAt: future }, now)).toBe('live')
  })
})

describe('when the page actually becomes reachable', () => {
  test('a live child route whose parent goes live next week is not reachable until the parent is', () => {
    const child = { liveAt: past, effectiveLiveAt: future }
    expect(getRouteLiveState(child, now)).toBe('scheduled')
    expect(routeLiveStateLabel(child, now)).toBe('Scheduled')
    expect(routeReachableAt(child)).toBe(future)
    expect(isRouteGatedByAncestor(child, now)).toBe(true)
  })

  test('a draft ancestor holds the whole branch back however live the child is', () => {
    expect(getRouteLiveState({ liveAt: past, effectiveLiveAt: null }, now)).toBe('draft')
  })

  test('a route with no ancestors gating it reports its own state', () => {
    const route = { liveAt: past, effectiveLiveAt: past }
    expect(getRouteLiveState(route, now)).toBe('live')
    expect(isRouteGatedByAncestor(route, now)).toBe(false)
  })

  test('an effective date earlier than the route own date is not a parent gate', () => {
    expect(isRouteGatedByAncestor({ liveAt: '3999-01-01T00:00:00+00:00', effectiveLiveAt: future }, now)).toBe(false)
  })

  test('the same instant written two ways is not mistaken for a parent gate', () => {
    expect(isRouteGatedByAncestor({ liveAt: '2999-01-01T00:00:00+00:00', effectiveLiveAt: '2999-01-01T00:00:00.000Z' }, now)).toBe(false)
  })

  test('a missing effective date is a route nobody can reach, never a route assumed live', () => {
    expect(getRouteLiveState({ liveAt: past }, now)).toBe('draft')
    expect(getRouteLiveState({ liveAt: future }, now)).toBe('draft')
    expect(routeReachableAt({ liveAt: past })).toBeUndefined()
    expect(isRouteGatedByAncestor({ liveAt: past }, now)).toBe(true)
  })

  test('a parent date already passed no longer holds the page back', () => {
    expect(isRouteGatedByAncestor({ liveAt: '2026-09-01T07:05:00Z', effectiveLiveAt: '2026-09-01T07:07:00Z' }, now)).toBe(false)
  })

  test('a parent date of exactly now is reachable', () => {
    expect(isRouteGatedByAncestor({ liveAt: '2026-09-01T07:05:00Z', effectiveLiveAt: now.toISOString() }, now)).toBe(false)
  })

  test('a parent date still to come holds the page back', () => {
    expect(isRouteGatedByAncestor({ liveAt: '2026-09-01T07:05:00Z', effectiveLiveAt: '2026-09-20T12:00:00.001Z' }, now)).toBe(true)
  })
})

describe('reading the effective go-live date off a route resource', () => {
  test('reads the effective date from resource metadata, where the API resolves it per request', () => {
    const publication = routePublicationFromResource({ liveAt: past, _metadata: { persisted: true, effectiveLiveAt: future } })
    expect(routeReachableAt(publication)).toBe(future)
    expect(getRouteLiveState(publication, now)).toBe('scheduled')
    expect(isRouteGatedByAncestor(publication, now)).toBe(true)
  })

  test('a route no ancestor gates carries its own date as its effective date', () => {
    const publication = routePublicationFromResource({ liveAt: past, _metadata: { persisted: true, effectiveLiveAt: past } })
    expect(getRouteLiveState(publication, now)).toBe('live')
    expect(isRouteGatedByAncestor(publication, now)).toBe(false)
  })

  test('ignores a top level effective date, which the API no longer sends', () => {
    const publication = routePublicationFromResource({ liveAt: past, effectiveLiveAt: future })
    expect(routeReachableAt(publication)).toBeUndefined()
    expect(getRouteLiveState(publication, now)).toBe('draft')
  })

  test('a null effective date in metadata is a draft ancestor', () => {
    const publication = routePublicationFromResource({ liveAt: past, _metadata: { persisted: true, effectiveLiveAt: null } })
    expect(getRouteLiveState(publication, now)).toBe('draft')
    expect(isRouteGatedByAncestor(publication, now)).toBe(true)
  })

  test('metadata without the key means the same, because the API omits a null it resolved', () => {
    const publication = routePublicationFromResource({ liveAt: past, _metadata: { persisted: true } })
    expect(getRouteLiveState(publication, now)).toBe('draft')
    expect(isRouteGatedByAncestor(publication, now)).toBe(true)
  })

  test('a route with no metadata at all is not live', () => {
    expect(getRouteLiveState(routePublicationFromResource({ liveAt: future }), now)).toBe('draft')
    expect(getRouteLiveState(routePublicationFromResource({ liveAt: past, _metadata: null }), now)).toBe('draft')
  })

  test('an absent resource is a draft rather than a throw', () => {
    expect(getRouteLiveState(routePublicationFromResource(undefined), now)).toBe('draft')
  })

  test('keeps the route own date so the editor still edits the date it owns', () => {
    expect(routePublicationFromResource({ liveAt: past, _metadata: { persisted: true, effectiveLiveAt: future } }).liveAt).toBe(past)
  })
})

describe('display', () => {
  test('labels each state the same way wherever a route is listed', () => {
    expect(routeLiveStateLabel({ liveAt: past, effectiveLiveAt: past }, now)).toBe('Live')
    expect(routeLiveStateLabel({ liveAt: future, effectiveLiveAt: future }, now)).toBe('Scheduled')
    expect(routeLiveStateLabel({ liveAt: null }, now)).toBe('Not live')
    expect(routeLiveStateLabel({}, now)).toBe('Not live')
  })
})

describe('a route that stops being live (api-components-bundle#656)', () => {
  const originalTz = process.env.TZ
  const wentLive = '2026-01-01T00:00:00Z'
  const endsSoon = '2026-10-01T08:30:00Z'
  const endsLater = '2026-12-01T09:00:00Z'
  const ended = '2026-09-01T07:00:00Z'
  const earlierEnded = '2026-08-01T07:00:00Z'

  beforeEach(() => {
    process.env.TZ = 'America/New_York'
  })

  afterEach(() => {
    process.env.TZ = originalTz
  })

  test('reads its own end and the earliest end along its routed parents off the resource', () => {
    expect(routePublicationFromResource({ liveAt: wentLive, liveUntil: endsLater, _metadata: { effectiveLiveAt: wentLive, effectiveLiveUntil: endsSoon } })).toEqual({
      liveAt: wentLive,
      effectiveLiveAt: wentLive,
      liveUntil: endsLater,
      effectiveLiveUntil: endsSoon,
    })
  })

  describe('when visitors can reach it', () => {
    test('a live route with an end still to come is live until then', () => {
      expect(getRouteLiveState({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: endsSoon, effectiveLiveUntil: endsSoon }, now)).toBe('live')
    })

    test('once its end has passed visitors can no longer reach it', () => {
      expect(getRouteLiveState({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: ended, effectiveLiveUntil: ended }, now)).toBe('ended')
      expect(routeLiveStateLabel({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: ended, effectiveLiveUntil: ended }, now)).toBe('Ended')
    })

    test('an end of exactly now has ended, as the API decides it', () => {
      expect(getRouteLiveState({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: now.toISOString(), effectiveLiveUntil: now.toISOString() }, now)).toBe('ended')
    })

    test('a parent route that has ended takes the page down with it, whatever the route own end says', () => {
      expect(getRouteLiveState({ liveAt: wentLive, effectiveLiveAt: wentLive, effectiveLiveUntil: ended }, now)).toBe('ended')
    })

    test('an own end the API did not echo as effective still ends the route, since the effective end is never later than its own', () => {
      expect(getRouteLiveState({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: ended }, now)).toBe('ended')
    })

    test('the route own go-live state, the one the editor chooses, ignores the end', () => {
      expect(getRouteOwnLiveState({ liveAt: wentLive, liveUntil: ended }, now)).toBe('live')
    })
  })

  describe('the status badge', () => {
    test('a live route with an end still to come says when it ends', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: endsSoon, effectiveLiveUntil: endsSoon }, now)).toEqual({ tone: 'success', text: 'Live · ends 1 Oct 2026, 04:30', clock: false })
    })

    test('a live route with no end is just Live', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive }, now)).toEqual({ tone: 'success', text: 'Live', clock: false })
    })

    test('once its own end has passed it says when it ended, neutral like Not live', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: ended, effectiveLiveUntil: ended }, now)).toEqual({ tone: 'neutral', text: 'Ended 1 Sep 2026, 03:00', clock: false })
    })

    test('a parent route ending sooner than the route own end is inherited', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: endsLater, effectiveLiveUntil: endsSoon }, now)).toEqual({ tone: 'success', text: 'Inherited ends 1 Oct 2026, 04:30', clock: false })
    })

    test('a parent route end is inherited by a route with no end of its own', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, effectiveLiveUntil: endsSoon }, now)).toEqual({ tone: 'success', text: 'Inherited ends 1 Oct 2026, 04:30', clock: false })
    })

    test('a parent route that has ended is inherited, without a date', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: endsLater, effectiveLiveUntil: earlierEnded }, now)).toEqual({ tone: 'neutral', text: 'Inherited ended', clock: false })
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, effectiveLiveUntil: earlierEnded }, now)).toEqual({ tone: 'neutral', text: 'Inherited ended', clock: false })
    })

    test('the same instant written two ways is the route own end, never inherited', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: '2026-10-01T08:30:00+00:00', effectiveLiveUntil: '2026-10-01T08:30:00.000Z' }, now).text).toBe('Live · ends 1 Oct 2026, 04:30')
    })

    test('an end later than the route own end is never inherited', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: endsSoon, effectiveLiveUntil: endsLater }, now).text).toBe('Live · ends 1 Oct 2026, 04:30')
    })

    test('a scheduled route with an end shows when it goes live until it is live', () => {
      const liveAt = '2026-09-25T13:00:00Z'
      expect(routeStatus({ liveAt, effectiveLiveAt: liveAt, liveUntil: endsSoon, effectiveLiveUntil: endsSoon }, now)).toEqual({ tone: 'accent', text: 'Scheduled · 25 Sep 2026, 09:00', clock: true })
    })

    test('a parent route going live later still wins over an end to come', () => {
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: '2026-09-25T13:00:00Z', liveUntil: endsSoon, effectiveLiveUntil: endsSoon }, now)).toEqual({ tone: 'accent', text: 'Inherited scheduled · 25 Sep 2026, 09:00', clock: true })
    })

    test('an end that has passed beats a go-live still to come, since the page will not be reachable', () => {
      const liveAt = '2026-09-25T13:00:00Z'
      expect(routeStatus({ liveAt, effectiveLiveAt: liveAt, effectiveLiveUntil: earlierEnded }, now).text).toBe('Inherited ended')
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: '2026-09-25T13:00:00Z', effectiveLiveUntil: earlierEnded }, now).text).toBe('Inherited ended')
    })

    test('a route that is not live says so even when an end has passed, because it never went live', () => {
      expect(routeStatus({ liveAt: null, liveUntil: ended, effectiveLiveUntil: ended }, now)).toEqual({ tone: 'neutral', text: 'Not live', clock: false })
      expect(routeStatus({ liveAt: wentLive, effectiveLiveAt: null, effectiveLiveUntil: ended }, now)).toEqual({ tone: 'neutral', text: 'Inherited not live', clock: false })
    })

    test('reads the browser clock it is given, so an end passes without a re-fetch', () => {
      const publication = { liveAt: wentLive, effectiveLiveAt: wentLive, liveUntil: endsSoon, effectiveLiveUntil: endsSoon }
      expect(routeStatus(publication, new Date('2026-10-01T08:29:59.999Z')).text).toBe('Live · ends 1 Oct 2026, 04:30')
      expect(routeStatus(publication, new Date('2026-10-01T08:30:00.000Z')).text).toBe('Ended 1 Oct 2026, 04:30')
    })

    test('the existing states keep their badges', () => {
      expect(routeStatus({ liveAt: future, effectiveLiveAt: future }, now)).toEqual({ tone: 'accent', text: `Scheduled · ${formatDateTime(future)}`, clock: true })
      expect(routeStatus({ liveAt: null }, now)).toEqual({ tone: 'neutral', text: 'Not live', clock: false })
      expect(routeStatus({ liveAt: past, effectiveLiveAt: future }, now)).toEqual({ tone: 'accent', text: `Inherited scheduled · ${formatDateTime(future)}`, clock: true })
      expect(routeStatus({ liveAt: past }, now)).toEqual({ tone: 'neutral', text: 'Inherited not live', clock: false })
    })
  })
})

describe('an end a parent route sets for the route (api-components-bundle#656)', () => {
  const wentLive = '2026-01-01T00:00:00Z'

  test('a parent ending sooner than the route own end, or a route with no end of its own, inherits it, still to come', () => {
    expect(inheritedRouteEnd({ liveAt: wentLive, liveUntil: '2026-12-01T09:00:00Z', effectiveLiveUntil: '2026-10-01T08:30:00Z' }, now)).toEqual({ at: '2026-10-01T08:30:00Z', ended: false })
    expect(inheritedRouteEnd({ liveAt: wentLive, effectiveLiveUntil: '2026-10-01T08:30:00Z' }, now)).toEqual({ at: '2026-10-01T08:30:00Z', ended: false })
  })

  test('a parent end at or before now has ended', () => {
    expect(inheritedRouteEnd({ liveAt: wentLive, effectiveLiveUntil: '2026-09-01T07:00:00Z' }, now)).toEqual({ at: '2026-09-01T07:00:00Z', ended: true })
    expect(inheritedRouteEnd({ liveAt: wentLive, effectiveLiveUntil: now.toISOString() }, now)).toEqual({ at: now.toISOString(), ended: true })
  })

  test('the route own end, however written, or no end at all, is not inherited', () => {
    expect(inheritedRouteEnd({ liveAt: wentLive, liveUntil: '2026-10-01T08:30:00+00:00', effectiveLiveUntil: '2026-10-01T08:30:00.000Z' }, now)).toBeUndefined()
    expect(inheritedRouteEnd({ liveAt: wentLive, liveUntil: '2026-10-01T08:30:00Z' }, now)).toBeUndefined()
    expect(inheritedRouteEnd({ liveAt: wentLive }, now)).toBeUndefined()
    expect(inheritedRouteEnd(undefined, now)).toBeUndefined()
  })
})
