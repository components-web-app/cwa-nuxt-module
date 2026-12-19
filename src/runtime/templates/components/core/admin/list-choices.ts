// The single-choice filters of an admin list, kept in the URL, and which of its query keys are filters.
import type { LocationQuery } from 'vue-router'
import { userRoleLevels } from '#cwa/admin/account/user-roles'

export interface ListChoice {
  key: string
  label: string
  options: { label: string, value: string }[]
}

const NOT_A_FILTER = /^(?:page|perPage|order(?:\[.*\])?|cwa_force)$/

export const routeStatusChoice: ListChoice = {
  key: 'routeStatus',
  label: 'Status',
  options: [
    { label: 'Live', value: 'live' },
    { label: 'Scheduled', value: 'scheduled' },
    { label: 'Not live', value: 'not_live' },
    { label: 'Ended', value: 'ended' },
    { label: 'No route', value: 'no_route' },
    { label: 'Public without a route', value: 'public_without_route' },
  ],
}

export const accountStatusChoice: ListChoice = {
  key: 'accountStatus',
  label: 'Status',
  options: [
    { label: 'Active', value: 'active' },
    { label: 'Email not verified', value: 'unverified' },
    { label: 'Disabled', value: 'disabled' },
  ],
}

export const roleLevelChoice: ListChoice = {
  key: 'roleLevel',
  label: 'Role',
  options: userRoleLevels.map(({ label, value }) => ({ label, value })),
}

export function chosenValue(query: LocationQuery, choice: ListChoice) {
  return choice.options.find(option => option.value === query[choice.key])?.value
}

export function withoutUnknownChoices(query: LocationQuery, choices: ListChoice[] = []): LocationQuery {
  const unknown = choices.filter(choice => !chosenValue(query, choice)).map(choice => choice.key)
  return Object.fromEntries(Object.entries(query).filter(([key]) => !unknown.includes(key)))
}

export function activeFilterKeys(query: LocationQuery, choices?: ListChoice[]) {
  return Object.entries(withoutUnknownChoices(query, choices)).flatMap(([key, value]) =>
    !NOT_A_FILTER.test(key) && (Array.isArray(value) ? value.some(entry => !!entry?.trim()) : !!value?.trim()) ? [key] : [])
}

export function withoutFilters(query: LocationQuery, keep: string[] = []): LocationQuery {
  return Object.fromEntries(Object.entries(query).filter(([key]) => key !== 'page' && (NOT_A_FILTER.test(key) || keep.includes(key))))
}

export function listedParameters(collection?: Record<string, any>): string[] {
  const mapping: { variable?: string }[] = collection?.search?.mapping ?? []
  return mapping.flatMap(({ variable }) => variable ?? [])
}
