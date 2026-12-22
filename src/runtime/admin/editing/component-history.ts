// Steps through a component's earlier versions, showing one in its place on the page without changing it.
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import { previewRestore, readVersions, restoreRefusal } from '#cwa/api/reports/change-history'
import type { ChangeHistoryVersion, RestorePreview, RestoreResult, VersionSide } from '#cwa/api/reports/change-history'
import { modelEditors } from '#cwa/resources/model-editors'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { isFreeEscape } from '#cwa/admin/editing/free-escape'

export type ComponentHistory = ReturnType<typeof createComponentHistory>

export type HistoryNotice = 'unsaved' | 'schedule' | 'failed' | 'no-before'

export interface HistoryStep {
  entry: ChangeHistoryVersion
  version: VersionSide
  published?: ChangeHistoryVersion
}

interface ListCounts {
  entries: number
  publishes: number
  created: boolean
}

export type HistoryUnavailable = 'off' | 'forbidden' | 'failed'

const OWN_FIELDS = ['@id', '_metadata', 'publishedResource', 'draftResource', 'publishedAt', 'componentPositions']

export function versionData(stored: CwaResource, compared: CwaResource | undefined, changes: RestorePreview['changes'], pathOf: (route: string) => string | undefined): CwaResource {
  const own = Object.fromEntries(Object.entries(stored).filter(([field]) => OWN_FIELDS.includes(field)))
  const content = Object.fromEntries(Object.entries(compared ?? stored).filter(([field]) => !OWN_FIELDS.includes(field)))
  const restored = Object.fromEntries(Object.entries(changes).filter(([, change]) => change.restorable !== false).map(([field, change]) => [field, change.restored]))
  const data = { ...content, ...restored, ...own } as CwaResource
  if ('route' in restored || 'rawPath' in restored) {
    data.url = data.route ? pathOf(data.route) : data.rawPath
  }
  return data
}

function hasBefore({ entries, publishes, created }: ListCounts) {
  return entries > publishes && !created
}

function stepCount(counts: ListCounts) {
  return counts.entries - counts.publishes + (hasBefore(counts) ? 1 : 0)
}

export function historySteps(entries: ChangeHistoryVersion[], counts: ListCounts): HistoryStep[] {
  const steps: HistoryStep[] = []
  let published: ChangeHistoryVersion | undefined
  for (const entry of entries) {
    if (entry.kind === 'publish') {
      published ??= entry
      continue
    }
    steps.push({ entry, version: 'after', published })
    published = undefined
  }
  const oldest = entries.findLast(({ kind }) => kind !== 'publish')
  if (oldest && entries.length >= counts.entries && hasBefore(counts)) {
    steps.push({ entry: oldest, version: 'before', published })
  }
  return steps
}

function createComponentHistory($cwa: Cwa) {
  const { resources, resourcesManager, admin } = $cwa
  const currentIri = admin.resourceStackManager.currentIri
  const ownerIri = computed(() => currentIri.value ? resources.findPublishedComponentIri(currentIri.value).value ?? currentIri.value : undefined)
  const pages = shallowRef<Record<number, ChangeHistoryVersion[]>>({})
  const counts = ref<ListCounts>({ entries: 0, publishes: 0, created: false })
  const total = computed(() => stepCount(counts.value))
  const keptDays = ref<number>()
  const position = ref(1)
  const loading = ref(false)
  const unavailable = ref<HistoryUnavailable>()
  const notice = ref<HistoryNotice>()
  const preview = shallowRef<RestorePreview>()
  const viewed = shallowRef<HistoryStep>()
  const timesCleared = ref(0)
  let request = 0
  let turns = 0

  function pagesRead() {
    let read = 0
    while (pages.value[read + 1]) {
      read++
    }
    return read
  }

  const listed = computed(() => Array.from({ length: pagesRead() }, (_, index) => pages.value[index + 1]!).flat())
  const steps = computed(() => historySteps(listed.value, counts.value))
  const step = computed(() => steps.value[position.value - 1])

  async function loadFirst(owner: string) {
    const answer = await readVersions($cwa, owner, 1)
    const all = answer.totalItems > answer.entries.length
    const [publishes = 0, creates = 0] = all
      ? (await Promise.all([readVersions($cwa, owner, 1, 'publish'), readVersions($cwa, owner, 1, 'create')])).map(({ totalItems }) => totalItems)
      : [answer.entries.filter(({ kind }) => kind === 'publish').length, answer.entries.filter(({ kind }) => kind === 'create').length]
    if (owner !== ownerIri.value) {
      return
    }
    keptDays.value = answer.maxAgeDays
    counts.value = { entries: answer.totalItems, publishes, created: creates > 0 }
    pages.value = { 1: answer.entries }
  }

  async function loadPage(owner: string, page: number) {
    const answer = await readVersions($cwa, owner, page)
    if (owner === ownerIri.value) {
      pages.value = { ...pages.value, [page]: answer.entries }
    }
    return answer.entries.length > 0
  }

  async function reach(owner: string, at: number, id: number) {
    while (id === request && steps.value.length < at && listed.value.length < counts.value.entries && await loadPage(owner, pagesRead() + 1)) {
      continue
    }
  }

  function reset() {
    request++
    loading.value = false
    position.value = 1
    notice.value = undefined
    preview.value = undefined
    viewed.value = undefined
    resources.viewVersion(undefined)
  }

  function leave() {
    turns++
    reset()
  }

  async function load() {
    const owner = ownerIri.value
    leave()
    if (!owner) {
      return
    }
    const id = request
    loading.value = true
    unavailable.value = undefined
    pages.value = {}
    try {
      await loadFirst(owner)
    }
    catch (error) {
      const status = (error as FetchError).statusCode
      if (id === request) {
        unavailable.value = status === 404 ? 'off' : status === 403 ? 'forbidden' : 'failed'
      }
    }
    finally {
      id === request && (loading.value = false)
    }
  }

  async function open() {
    if (!viewed.value && !loading.value) {
      await load()
    }
  }

  function iris() {
    return currentIri.value ? resources.findAllPublishableIris(currentIri.value) : []
  }

  function unsaved() {
    const shown = iris()
    return modelEditors($cwa).some(editor => shown.includes(editor.iri() ?? '') && editor.hasUnsentChange())
      || shown.some(iri => Object.values(resources.getResource(iri).value?.fieldStates ?? {}).some(state => state.status === 'error' || state.status === 'conflict'))
  }

  async function show(at: number) {
    if (at === position.value || !ownerIri.value) {
      return
    }
    if (at <= 1) {
      leave()
      return
    }
    const turn = ++turns
    loading.value = true
    try {
      await Promise.all(iris().map(iri => resourcesManager.settleUpdates(iri, false)))
      if (turn === turns) {
        loading.value = true
        await stepTo(at)
      }
    }
    finally {
      turn === turns && (loading.value = false)
    }
  }

  async function stepTo(at: number) {
    const shown = currentIri.value!
    const owner = ownerIri.value!
    const id = ++request
    let target: HistoryStep | undefined
    notice.value = undefined
    try {
      if (position.value === 1) {
        pages.value = {}
        await loadFirst(owner)
      }
      const to = Math.min(at, total.value)
      if (id !== request || to <= 1) {
        return
      }
      position.value = to
      await reach(owner, to, id)
      target = steps.value[to - 1]
      if (id !== request) {
        return
      }
      if (!target || target.entry.kind === 'schedule') {
        clearView(target ? 'schedule' : 'failed')
        return
      }
      const answer = await previewRestore($cwa, target.entry, target.version)
      if (id !== request) {
        return
      }
      if (unsaved()) {
        leave()
        notice.value = 'unsaved'
        return
      }
      const draftIri = resources.findDraftComponentIri(shown).value
      const compared = () => draftIri && draftIri !== shown ? resources.getResource(draftIri).value?.data : undefined
      preview.value = answer
      viewed.value = target
      resources.viewVersion({
        iri: shown,
        apply: stored => versionData(stored, compared(), preview.value?.changes ?? {}, route => resources.getResource(route).value?.data?.path),
      })
    }
    catch (error) {
      const refused = target?.version === 'before' && ['nothing-before', 'before-refused'].includes(restoreRefusal(error, 'before').kind)
      id === request && clearView(refused ? 'no-before' : 'failed')
    }
  }

  function clearView(reason: HistoryNotice) {
    preview.value = undefined
    viewed.value = undefined
    resources.viewVersion(undefined)
    notice.value = reason
  }

  async function restored(result: RestoreResult | undefined) {
    const resource = result?.resource as CwaResource | null | undefined
    if (resource?.['@id']) {
      const moved = resource['@id'] !== currentIri.value
      resourcesManager.storeResource({ resource })
      moved && (admin.resourceStackManager.forcePublishedVersion.value = false)
    }
    await load()
  }

  function onKeydown(event: KeyboardEvent) {
    if (viewed.value && isFreeEscape(event)) {
      event.preventDefault()
      leave()
    }
  }

  watch(currentIri, reset, { flush: 'sync' })
  watch(() => admin.isEditing, leave, { flush: 'sync' })
  watch(ownerIri, () => {
    leave()
    pages.value = {}
    counts.value = { entries: 0, publishes: 0, created: false }
    timesCleared.value++
  }, { flush: 'sync' })
  window.addEventListener('keydown', onKeydown)
  onScopeDispose(() => window.removeEventListener('keydown', onKeydown))

  return { step, position, total, keptDays, loading, unavailable, notice, preview, viewed, timesCleared, open, load, show, leave, restored }
}

export function useComponentHistory($cwa: Cwa) {
  return $cwa.services.get('componentHistory', () => createComponentHistory($cwa))
}
