// Writes each field's save state to the store and tracks failed saves for their toasts.
import { toRaw } from 'vue'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type Cwa from '#cwa/cwa'

type Owner = Pick<Cwa, 'services'>
type FieldStateOwner = Pick<Cwa, 'resources' | 'resourcesManager' | 'services'>
type Iri = string | undefined

interface RequestError {
  statusCode?: number
  message?: string
  data?: any
}

interface Flight {
  count: number
  timer?: ReturnType<typeof setTimeout>
}

interface RefusedWrite {
  written: Map<string, CwaFieldState>
  retry?: () => unknown
}

export interface FieldStateBookkeeping {
  flights: Map<string, Flight>
  refused: Map<string, RefusedWrite>
}

const SLOW_AFTER = 1000
const PRECONDITION_FAILED = 'Someone else saved this first, so your change was not saved.'

function bookkeepingOf(owner: Owner): FieldStateBookkeeping {
  return owner.services.get('fieldStates', () => ({ flights: new Map(), refused: new Map() }))
}

function flightKey(iri: string, field: string) {
  return `${iri} ${field}`
}

function inFlight(owner: FieldStateOwner, iri: string, field: string) {
  return bookkeepingOf(owner).flights.get(flightKey(iri, field))?.count ?? 0
}

function stored(owner: FieldStateOwner, iri: Iri): iri is string {
  return !!iri && !!owner.resources.getResource(iri).value
}

function stateOf(owner: FieldStateOwner, iri: string, field: string): CwaFieldState | undefined {
  return owner.resources.getResource(iri).value?.fieldStates?.[field]
}

function put(owner: FieldStateOwner, iri: string, field: string, state: CwaFieldState | undefined) {
  owner.resourcesManager.setFieldState(iri, field, state)
}

function base(state: CwaFieldState | undefined): CwaFieldState {
  return { status: state?.status ?? 'idle', waiting: !!state?.waiting, slow: !!state?.slow }
}

function settle(owner: FieldStateOwner, iri: string, field: string) {
  const { flights } = bookkeepingOf(owner)
  const key = flightKey(iri, field)
  const flight = flights.get(key)
  if (!flight) {
    return 0
  }
  flight.count = Math.max(0, flight.count - 1)
  if (!flight.count) {
    clearTimeout(flight.timer)
    flights.delete(key)
  }
  return flight.count
}

function answersFor(propertyPath: string | undefined, field: string) {
  return propertyPath === field || !!propertyPath?.startsWith(`${field}.`) || !!propertyPath?.startsWith(`${field}[`)
}

export function violationField(propertyPath: string | undefined, fields: string[]) {
  return fields.find(field => answersFor(propertyPath, field))
}

function violationOf(error: RequestError, field: string): string | undefined {
  const violations: { propertyPath?: string, message?: string }[] = error.data?.violations ?? []
  return violations.find(({ propertyPath }) => answersFor(propertyPath, field))?.message
}

function errorOf(error: RequestError, field: string): NonNullable<CwaFieldState['error']> {
  const status = error.statusCode
  if (status === 412) {
    return { kind: 'precondition', status, message: PRECONDITION_FAILED }
  }
  if (!status) {
    return { kind: 'network', message: error.message || 'The request could not be sent.' }
  }
  if (status === 413) {
    return { kind: 'server', status, message: 'The file is larger than the server accepts.' }
  }
  const detail = error.data?.detail || error.data?.description || error.message || 'The server could not save it.'
  if (error.data?.violations) {
    return { kind: 'violation', status, message: violationOf(error, field) ?? detail }
  }
  return { kind: 'server', status, message: detail }
}

export function edited(owner: FieldStateOwner, iri: Iri, field: string) {
  if (!stored(owner, iri)) {
    return
  }
  const state = stateOf(owner, iri, field)
  const keep = state?.status === 'saving' || state?.status === 'conflict'
  put(owner, iri, field, {
    ...base(state),
    status: keep ? state!.status : 'pending',
    waiting: true,
    ...(state?.status === 'conflict' && { error: state.error, held: state.held }),
  })
}

export function unqueued(owner: FieldStateOwner, iri: Iri, field: string) {
  const state = stored(owner, iri) ? stateOf(owner, iri, field) : undefined
  if (iri && state) {
    put(owner, iri, field, state.status === 'pending' && !inFlight(owner, iri, field) ? undefined : { ...state, waiting: false })
  }
}

export function skipped(owner: FieldStateOwner, iri: Iri, field: string) {
  const state = stored(owner, iri) ? stateOf(owner, iri, field) : undefined
  if (!iri || !state || inFlight(owner, iri, field)) {
    unqueued(owner, iri, field)
    return
  }
  if (state.status === 'pending') {
    put(owner, iri, field, undefined)
    return
  }
  put(owner, iri, field, state.status === 'saving' ? { ...base(state), status: 'saved', waiting: false, savedAt: Date.now() } : { ...state, waiting: false })
}

export function started(owner: FieldStateOwner, iri: Iri, fields: string[]) {
  if (!stored(owner, iri)) {
    return
  }
  const { flights } = bookkeepingOf(owner)
  for (const field of fields) {
    const key = flightKey(iri, field)
    const flight = flights.get(key) ?? { count: 0 }
    flights.set(key, flight)
    flight.count++
    if (!flight.timer) {
      flight.timer = setTimeout(() => {
        const state = stateOf(owner, iri, field)
        flight.count && state && put(owner, iri, field, { ...state, slow: true })
      }, SLOW_AFTER)
    }
    put(owner, iri, field, { ...base(stateOf(owner, iri, field)), status: 'saving' })
  }
}

export function succeeded(owner: FieldStateOwner, iri: Iri, fields: string[], to: Iri = iri) {
  if (!stored(owner, iri)) {
    return
  }
  const target = stored(owner, to) ? to : iri
  for (const field of fields) {
    const flying = settle(owner, iri, field)
    const state = stateOf(owner, iri, field)
    const next: CwaFieldState = state?.held
      ? { ...state, slow: !!flying && state.slow }
      : {
          ...base(state),
          status: flying || state?.waiting ? 'saving' : 'saved',
          slow: !!flying && !!state?.slow,
          savedAt: Date.now(),
        }
    put(owner, iri, field, undefined)
    put(owner, target, field, next)
  }
}

export function failed(owner: FieldStateOwner, iri: Iri, fields: string[], error: RequestError, to: Iri = iri) {
  if (!stored(owner, iri)) {
    return
  }
  const target = stored(owner, to) ? to : iri
  for (const field of fields) {
    const flying = settle(owner, iri, field)
    const state = stateOf(owner, iri, field)
    const own = target === iri ? state : stateOf(owner, target, field)
    const heldValue = own?.held
    put(owner, iri, field, undefined)
    put(owner, target, field, {
      ...base(state),
      waiting: !!state?.waiting || !!own?.waiting,
      slow: !!flying && !!state?.slow,
      status: heldValue ? 'conflict' : 'error',
      error: errorOf(error, field),
      ...(heldValue && { held: heldValue }),
    })
  }
}

export function settled(owner: FieldStateOwner, iri: Iri, fields: string[], response: CwaResource | undefined, error: RequestError | undefined) {
  const answered = error ? error.statusCode === 412 && error.data?.['@id'] : response?.['@id']
  const to = typeof answered === 'string' ? answered : undefined
  error ? failed(owner, iri, fields, error, to) : succeeded(owner, iri, fields, to)
}

export function held(owner: FieldStateOwner, iri: Iri, field: string, change: CwaFieldState['held']) {
  if (!stored(owner, iri)) {
    return
  }
  const state = stateOf(owner, iri, field)
  if (change) {
    put(owner, iri, field, { ...base(state), status: 'conflict', held: change })
    return
  }
  if (!state) {
    return
  }
  const status = inFlight(owner, iri, field) ? 'saving' : state.waiting ? 'pending' : undefined
  put(owner, iri, field, status ? { ...base(state), status } : undefined)
}

export function invalid(owner: FieldStateOwner, iri: Iri, field: string, message: string | undefined) {
  if (!stored(owner, iri)) {
    return
  }
  const state = stateOf(owner, iri, field)
  if (message) {
    put(owner, iri, field, { ...base(state), status: 'error', waiting: false, error: { kind: 'invalid', message } })
    return
  }
  state?.error?.kind === 'invalid' && put(owner, iri, field, undefined)
}

export function cleared(owner: FieldStateOwner, iri: Iri, field: string) {
  stored(owner, iri) && put(owner, iri, field, undefined)
}

export function moved(owner: FieldStateOwner, from: Iri, to: Iri, field: string, flying: boolean) {
  if (!to) {
    return released(owner, from, field, flying)
  }
  if (!from || from === to) {
    return
  }
  if (flying) {
    settle(owner, from, field)
    const { flights } = bookkeepingOf(owner)
    const flight = flights.get(flightKey(to, field)) ?? { count: 0 }
    flights.set(flightKey(to, field), flight)
    flight.count++
  }
  const state = stored(owner, from) ? stateOf(owner, from, field) : undefined
  if (!state) {
    return
  }
  put(owner, from, field, undefined)
  stored(owner, to) && put(owner, to, field, state)
}

export function released(owner: FieldStateOwner, iri: Iri, field: string, flying: boolean) {
  if (!iri) {
    return
  }
  flying && settle(owner, iri, field)
  cleared(owner, iri, field)
}

function untouched(owner: FieldStateOwner, iri: string, refused: RefusedWrite, field: string) {
  const state = stateOf(owner, iri, field)
  return !!state && toRaw(state) === refused.written.get(field)
}

export function writeSaved(owner: FieldStateOwner, iri: Iri) {
  const refusals = bookkeepingOf(owner).refused
  const refused = iri ? refusals.get(iri) : undefined
  if (!stored(owner, iri) || !refused) {
    return
  }
  refusals.delete(iri)
  for (const field of refused.written.keys()) {
    untouched(owner, iri, refused, field) && put(owner, iri, field, undefined)
  }
}

export function writeRefused(owner: FieldStateOwner, iri: Iri, messages: Record<string, string>, status: number, retry?: () => unknown) {
  if (!stored(owner, iri)) {
    return
  }
  writeSaved(owner, iri)
  const refused: RefusedWrite = { written: new Map(), retry }
  for (const [field, message] of Object.entries(messages)) {
    const state = stateOf(owner, iri, field)
    const next: CwaFieldState = {
      ...base(state),
      slow: false,
      status: state?.held ? 'conflict' : 'error',
      error: { kind: 'violation', status, message },
      ...(state?.held && { held: state.held }),
    }
    refused.written.set(field, next)
    put(owner, iri, field, next)
  }
  bookkeepingOf(owner).refused.set(iri, refused)
}

export function holdsFailedSave(owner: Owner, iri: string, states: Record<string, CwaFieldState>) {
  const refused = bookkeepingOf(owner).refused.get(iri)
  return Object.entries(states).some(([field, state]) => state.status === 'conflict' || (state.status === 'error' && toRaw(state) !== refused?.written.get(field)))
}

export function retryWrite(owner: FieldStateOwner, iri: Iri, field: string) {
  const refused = iri ? bookkeepingOf(owner).refused.get(iri) : undefined
  if (!stored(owner, iri) || !refused || !untouched(owner, iri, refused, field)) {
    return false
  }
  refused.retry?.()
  return true
}

export interface FailedSave {
  iri: string
  field: string
  label: () => string
  retry?: () => void
  reset: () => void
}

export interface FailedSaves {
  saves: Map<string, FailedSave>
  listeners: Set<() => void>
}

function failuresOf(owner: Owner): FailedSaves {
  return owner.services.get('failedSaves', () => ({ saves: new Map(), listeners: new Set<() => void>() }))
}

function failedSaveKey(save: FailedSave) {
  return `${save.iri} ${save.field}`
}

export function failedSaves(owner: Owner): ReadonlyMap<string, FailedSave> {
  return failuresOf(owner).saves
}

export function onFailedSavesChange(owner: Owner, listener: () => void) {
  const { listeners } = failuresOf(owner)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function changed(owner: Owner) {
  failuresOf(owner).listeners.forEach(listener => listener())
}

export function trackFailedSave(owner: Owner, save: FailedSave) {
  failuresOf(owner).saves.set(failedSaveKey(save), save)
  changed(owner)
}

export function forgetFailedSave(owner: Owner, save: FailedSave) {
  const { saves } = failuresOf(owner)
  const key = failedSaveKey(save)
  if (saves.get(key) === save) {
    saves.delete(key)
    changed(owner)
  }
}
