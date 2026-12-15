// Works out a route's go-live and end state, inherited or its own, and the badge text for it.
import { formatDateTime } from './date-time-input'

export type RouteLiveState = 'live' | 'scheduled' | 'draft'
export type RouteReachState = RouteLiveState | 'ended'

export interface CwaRouteLiveAt {
  liveAt?: string | null
  effectiveLiveAt?: string | null
  liveUntil?: string | null
  effectiveLiveUntil?: string | null
}

export interface CwaRouteLiveAtResource {
  liveAt?: string | null
  liveUntil?: string | null
  _metadata?: { effectiveLiveAt?: string | null, effectiveLiveUntil?: string | null, [key: string]: unknown } | null
}

export interface RouteStatus {
  tone: 'success' | 'accent' | 'neutral'
  text: string
  clock: boolean
}

const stateLabels: Record<RouteReachState, string> = {
  live: 'Live',
  scheduled: 'Scheduled',
  draft: 'Not live',
  ended: 'Ended',
}

function timeOf(value: string | null | undefined): number | undefined {
  if (!value) {
    return undefined
  }
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? undefined : time
}

function stateFromDate(value: string | null | undefined, now: Date): RouteLiveState {
  const time = timeOf(value)
  if (time === undefined) {
    return 'draft'
  }
  return time <= now.getTime() ? 'live' : 'scheduled'
}

export function routePublicationFromResource(resource?: CwaRouteLiveAtResource | null): CwaRouteLiveAt {
  return {
    liveAt: resource?.liveAt,
    effectiveLiveAt: resource?._metadata?.effectiveLiveAt,
    liveUntil: resource?.liveUntil,
    effectiveLiveUntil: resource?._metadata?.effectiveLiveUntil,
  }
}

export function getRouteOwnLiveState(resource?: CwaRouteLiveAt | null, now: Date = new Date()): RouteLiveState {
  return stateFromDate(resource?.liveAt, now)
}

export function routeReachableAt(resource?: CwaRouteLiveAt | null): string | null | undefined {
  return resource?.effectiveLiveAt
}

function routeEnd(resource?: CwaRouteLiveAt | null): { at: string, inherited: boolean } | undefined {
  const own = timeOf(resource?.liveUntil)
  const effective = timeOf(resource?.effectiveLiveUntil)
  if (effective !== undefined && (own === undefined || effective < own)) {
    return { at: resource!.effectiveLiveUntil!, inherited: true }
  }
  return own === undefined ? undefined : { at: resource!.liveUntil!, inherited: false }
}

function hasEnded(end: { at: string } | undefined, now: Date) {
  return !!end && timeOf(end.at)! <= now.getTime()
}

export function inheritedRouteEnd(resource?: CwaRouteLiveAt | null, now: Date = new Date()): { at: string, ended: boolean } | undefined {
  const end = routeEnd(resource)
  return end?.inherited ? { at: end.at, ended: hasEnded(end, now) } : undefined
}

export function getRouteLiveState(resource?: CwaRouteLiveAt | null, now: Date = new Date()): RouteReachState {
  return hasEnded(routeEnd(resource), now) ? 'ended' : stateFromDate(routeReachableAt(resource), now)
}

export function isRouteGatedByAncestor(resource?: CwaRouteLiveAt | null, now: Date = new Date()): boolean {
  if (!resource?.liveAt) {
    return false
  }
  if (!resource.effectiveLiveAt) {
    return true
  }
  const own = timeOf(resource.liveAt)
  const effective = timeOf(resource.effectiveLiveAt)
  if (own === undefined || effective === undefined) {
    return false
  }
  return effective > own && effective > now.getTime()
}

export function routeLiveStateLabel(resource?: CwaRouteLiveAt | null, now: Date = new Date()): string {
  return stateLabels[getRouteLiveState(resource, now)]
}

export function routeStatus(resource?: CwaRouteLiveAt | null, now: Date = new Date()): RouteStatus {
  const goesLive = stateFromDate(routeReachableAt(resource), now)
  if (goesLive === 'draft') {
    return { tone: 'neutral', text: isRouteGatedByAncestor(resource, now) ? 'Inherited not live' : stateLabels.draft, clock: false }
  }
  const end = routeEnd(resource)
  if (hasEnded(end, now)) {
    return { tone: 'neutral', text: end!.inherited ? 'Inherited ended' : `Ended ${formatDateTime(end!.at)}`, clock: false }
  }
  if (goesLive === 'scheduled') {
    const prefix = isRouteGatedByAncestor(resource, now) ? 'Inherited scheduled' : stateLabels.scheduled
    return { tone: 'accent', text: `${prefix} · ${formatDateTime(routeReachableAt(resource))}`, clock: true }
  }
  if (end) {
    return { tone: 'success', text: end.inherited ? `Inherited ends ${formatDateTime(end.at)}` : `Live · ends ${formatDateTime(end.at)}`, clock: false }
  }
  return { tone: 'success', text: stateLabels.live, clock: false }
}
