// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { computed } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { hasTrash, trashablePositions, useComponentTrash } from './component-trash'
import { registerInstance } from '../editing/manageable-instances'
import { CwaServices } from '#cwa/cwa-services'
import type Cwa from '#cwa/cwa'
import { httpError } from '../../../../test/utils/http-error'
import { fakeAdmin } from '../../../../test/utils/fake-admin'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

const { show } = vi.hoisted(() => ({ show: vi.fn() }))
vi.mock('#cwa/composables/cwa-toast', () => ({ useCwaToast: () => ({ show, dismiss: vi.fn() }) }))
vi.mock('#build/cwa-config', () => ({ resourcesConfig: {} }))

const LIVE = '/component/texts/live'
const DRAFT = '/component/texts/draft'
const ONE = '/_/component_positions/1'
const TWO = '/_/component_positions/2'
const GROUP = '/_/component_groups/g'
const ELSEWHERE = '/_/component_groups/elsewhere'

function build({ refuse = {}, currentIds = [GROUP], isEditing = true, roles = ['ROLE_CMS_ADMIN'] }: { refuse?: Record<string, unknown>, currentIds?: string[], isEditing?: boolean, roles?: string[] } = {}) {
  const calls: string[] = []
  const groups: Record<string, string> = { [ONE]: GROUP, [TWO]: ELSEWHERE }
  const { admin } = fakeAdmin()
  const fetch = vi.fn(async (path: string, options: any = {}) => {
    calls.push(`${options.method ?? 'GET'} ${path}`)
    if (refuse[path]) {
      throw refuse[path]
    }
    return { totalItems: 0, entries: [] }
  })
  const $cwa = {
    cwaFetch: { fetch },
    events: new CwaEvents(CWA_EVENTS),
    services: new CwaServices(),
    auth: { hasRole: (role: string) => roles.includes(role) },
    admin: { isEditing, ...admin },
    resources: {
      currentIds,
      findAllPublishableIris: () => [LIVE, DRAFT],
      getResource: (iri: string) => computed(() => groups[iri] ? { data: { componentGroup: groups[iri], component: LIVE } } : undefined),
    },
    resourcesManager: {
      settleUpdates: vi.fn(async (iri: string, keepConflict: boolean) => {
        calls.push(`settle ${iri} ${keepConflict}`)
      }),
      queueComponentGroupWrite: vi.fn(async (group: string, write: () => Promise<unknown>) => {
        calls.push(`queue ${group}`)
        await write()
        calls.push(`end ${group}`)
      }),
      removeResource: vi.fn(({ resource }: { resource: string }) => {
        calls.push(`remove ${resource}`)
        groups[resource] = undefined as never
      }),
      refreshEndpoints: vi.fn(async (paths: string[]) => {
        calls.push(`refresh ${paths.join()}`)
      }),
      refreshComponentGroupOrder: vi.fn(async (group: string) => {
        calls.push(`order ${group}`)
      }),
    },
  } as unknown as Cwa
  return { $cwa, calls, fetch, admin }
}

const toast = () => show.mock.calls.at(-1)![0]

async function undo() {
  toast().actions[0].onClick()
  await flushPromises()
}

beforeEach(() => {
  show.mockReset()
})

describe('whether the API has a Trash', () => {
  test('a site without it is asked once and keeps today\'s permanent delete', async () => {
    const { $cwa, fetch } = build({ refuse: { '/_/component_bin': httpError(404) } })
    expect(await hasTrash($cwa)).toBe(false)
    expect(await hasTrash($cwa)).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test('one that has it is asked once', async () => {
    const { $cwa, fetch } = build()
    expect(await Promise.all([hasTrash($cwa), hasTrash($cwa)])).toEqual([true, true])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test.each([httpError(403), httpError(500), new Error('offline')])('any other failure answers no and is asked again, case %#', async (error) => {
    const { $cwa, fetch } = build({ refuse: { '/_/component_bin': error } })
    expect(await hasTrash($cwa)).toBe(false)
    await hasTrash($cwa)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

test('only a placement can go to Trash, never a page data slot, a page data property or a component held by another', () => {
  const location = { pageDataProperty: null, layout: null, renderedOn: [], renderedOnCount: 0 }
  expect([...trashablePositions({ positionCount: 2, pageDataCount: 1, total: 4, locations: [
    { ...location, componentPosition: ONE },
    { ...location, componentPosition: TWO, pageDataProperty: 'hero' },
    { ...location, componentPosition: null },
  ] })]).toEqual([ONE])
  expect(trashablePositions({ positionCount: 1, pageDataCount: 0, total: 1 }).size).toBe(0)
  expect(trashablePositions(undefined).size).toBe(0)
})

describe('moving to Trash', () => {
  test('sends waiting typing first, then takes it off the page inside its group\'s write queue', async () => {
    const { $cwa, calls } = build()
    expect(await useComponentTrash($cwa).moveToTrash(DRAFT, 'Text', [ONE])).toBe(true)
    expect(calls).toEqual([`settle ${LIVE} false`, `settle ${DRAFT} false`, `queue ${GROUP}`, `POST ${ONE}/bin`, `remove ${ONE}`, `refresh ${GROUP}`, `end ${GROUP}`])
    expect(toast()).toEqual({ tone: 'success', title: '“Text” moved to Trash', description: 'You can restore it later from Site settings.', duration: 10_000, actions: [{ label: 'Undo', onClick: expect.any(Function) }] })
  })

  test('someone who can\'t open Site settings is not sent there', async () => {
    const { $cwa } = build({ roles: ['ROLE_CMS_EDITOR'] })
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])
    expect(toast().description).toBeUndefined()
    expect(toast().actions).toHaveLength(1)
  })

  test('Undo runs through the restore wrappers inside the group\'s write queue and is told as a restore from Trash', async () => {
    const { $cwa, calls } = build()
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])
    calls.length = 0
    $cwa.events.wrap('restore', async (action, next) => {
      calls.push(`wrap ${action.iri} ${action.targetIri} ${action.from}`)
      await next()
    })
    $cwa.events.on('cwa:resource:restored', payload => calls.push(`told ${JSON.stringify(payload)}`))
    await undo()
    expect(calls.slice(0, 4)).toEqual([`queue ${GROUP}`, `wrap ${LIVE} ${ONE} trash`, `POST ${ONE}/restore`, `told ${JSON.stringify({ iri: LIVE, targetIri: ONE, from: 'trash' })}`])
  })

  test('an Undo a wrapper stops restores nothing and says nothing, as a cancel would', async () => {
    const { $cwa, calls } = build()
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])
    calls.length = 0
    const toasts = show.mock.calls.length
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    $cwa.events.wrap('restore', async () => undefined)
    await undo()
    expect([calls.filter(call => call.startsWith('POST')), show.mock.calls.length - toasts, warn.mock.calls.length]).toEqual([[], 0, 1])
  })

  test('Undo puts it back where it was and selects it', async () => {
    const { $cwa, calls, admin } = build()
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])
    calls.length = 0
    registerInstance($cwa, ONE, { value: [] } as never)
    await undo()
    expect(calls).toEqual([`queue ${GROUP}`, `POST ${ONE}/restore`, `refresh ${ONE},${GROUP}`, `order ${GROUP}`, `end ${GROUP}`])
    expect(admin.selectResource).toHaveBeenCalledWith(ONE)
    expect(toast()).toEqual({ tone: 'success', title: '“Text” restored' })
  })

  test('Undo after leaving edit mode selects nothing', async () => {
    const { $cwa, admin } = build({ isEditing: false })
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])
    registerInstance($cwa, ONE, { value: [] } as never)
    await undo()
    expect(admin.selectResource).not.toHaveBeenCalled()
  })

  test('a refused Undo says why and that nothing was restored', async () => {
    const { $cwa, admin } = build({ refuse: { [`${ONE}/restore`]: httpError(409, { reason: 'group_full' }) } })
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])
    await undo()
    expect(toast()).toEqual({ tone: 'error', title: '“Text” wasn\'t restored', description: 'Its old place is full.' })
    expect(admin.selectResource).not.toHaveBeenCalled()
  })

  test('from several places, each is its own request, and only the group on screen is read again', async () => {
    const { $cwa, calls } = build()
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE, TWO])
    expect(calls.filter(call => /^(?:POST|refresh)/.test(call))).toEqual([`POST ${ONE}/bin`, `refresh ${GROUP}`, `POST ${TWO}/bin`])
    calls.length = 0
    await undo()
    expect(calls.filter(call => call.startsWith('POST'))).toEqual([`POST ${ONE}/restore`, `POST ${TWO}/restore`])
  })

  test('when one of several places is refused, says how many moved and why, stays until closed, and Undo restores only those', async () => {
    const { $cwa, calls } = build({ refuse: { [`${ONE}/bin`]: httpError(500) } })
    expect(await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE, TWO])).toBe(true)
    expect(toast()).toMatchObject({ tone: 'warning', title: '“Text” moved to Trash from 1 of 2 places', description: 'The server answered 500.', duration: undefined })
    expect(calls).not.toContain(`remove ${ONE}`)
    calls.length = 0
    await undo()
    expect(calls.filter(call => call.startsWith('POST'))).toEqual([`POST ${TWO}/restore`])
  })

  test('when Undo restores only some, says how many and why', async () => {
    const { $cwa } = build({ refuse: { [`${TWO}/restore`]: httpError(409, { reason: 'group_gone' }) } })
    await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE, TWO])
    await undo()
    expect(toast()).toEqual({ tone: 'warning', title: '“Text” restored to 1 of 2 places', description: 'Its old place no longer exists.' })
  })

  test('when nothing moved, says so and keeps the page and the selection', async () => {
    const { $cwa, calls } = build({ refuse: { [`${ONE}/bin`]: httpError(403, { reason: 'publish_permission_live_change' }) } })
    expect(await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])).toBe(false)
    expect(toast()).toEqual({ tone: 'error', title: '“Text” wasn\'t moved to Trash', description: 'This would change the live site straight away. Someone who can publish needs to do this.' })
    expect(calls.some(call => call.startsWith('remove'))).toBe(false)
  })

  test('one someone else has just moved there leaves the page too, with nothing to undo', async () => {
    const { $cwa, calls } = build({ refuse: { [`${ONE}/bin`]: httpError(409, { reason: 'already_binned' }) } })
    expect(await useComponentTrash($cwa).moveToTrash(LIVE, 'Text', [ONE])).toBe(true)
    expect(calls).toContain(`remove ${ONE}`)
    expect(toast().actions).toBeUndefined()
  })
})
