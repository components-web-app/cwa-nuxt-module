// Steps through a component's earlier versions, showing one in its place on the page without changing it.
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import type Cwa from '#cwa/cwa'
import { previewRestore, readVersions } from '#cwa/api/reports/change-history'
import type { ChangeHistoryVersion, RestorePreview, RestoreResult } from '#cwa/api/reports/change-history'
import { modelEditors } from '#cwa/resources/model-editors'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { isFreeEscape } from '#cwa/admin/editing/free-escape'

export type ComponentHistory = ReturnType<typeof createComponentHistory>

export type HistoryNotice = 'unsaved' | 'schedule' | 'failed'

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

function createComponentHistory($cwa: Cwa) {
  const { resources, resourcesManager, admin } = $cwa
  const currentIri = admin.resourceStackManager.currentIri
  const ownerIri = computed(() => currentIri.value ? resources.findPublishedComponentIri(currentIri.value).value ?? currentIri.value : undefined)
  const pages = shallowRef<Record<number, ChangeHistoryVersion[]>>({})
  const total = ref(0)
  const itemsPerPage = ref(30)
  const keptDays = ref<number>()
  const position = ref(1)
  const loading = ref(false)
  const unavailable = ref<HistoryUnavailable>()
  const notice = ref<HistoryNotice>()
  const preview = shallowRef<RestorePreview>()
  const viewed = shallowRef<ChangeHistoryVersion>()
  const timesCleared = ref(0)
  let request = 0
  let turns = 0

  function entryAt(at: number) {
    const index = at - 1
    return pages.value[Math.floor(index / itemsPerPage.value) + 1]?.[index % itemsPerPage.value]
  }

  const entry = computed(() => entryAt(position.value))

  async function loadPage(owner: string, page: number) {
    const answer = await readVersions($cwa, owner, page)
    if (owner !== ownerIri.value) {
      return
    }
    total.value = answer.totalItems
    itemsPerPage.value = answer.itemsPerPage
    keptDays.value = answer.maxAgeDays
    pages.value = { ...pages.value, [page]: answer.entries }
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
      await loadPage(owner, 1)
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
        await step(at)
      }
    }
    finally {
      turn === turns && (loading.value = false)
    }
  }

  async function step(at: number) {
    const shown = currentIri.value!
    const owner = ownerIri.value!
    const id = ++request
    notice.value = undefined
    try {
      if (position.value === 1) {
        pages.value = {}
        await loadPage(owner, 1)
      }
      const target = Math.min(at, total.value)
      if (id !== request || target <= 1) {
        return
      }
      position.value = target
      entryAt(target) || await loadPage(owner, Math.ceil(target / itemsPerPage.value))
      const version = entryAt(target)
      if (id !== request) {
        return
      }
      if (!version || version.kind === 'schedule') {
        clearView(version ? 'schedule' : 'failed')
        return
      }
      const answer = await previewRestore($cwa, version)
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
      viewed.value = version
      resources.viewVersion({
        iri: shown,
        apply: stored => versionData(stored, compared(), preview.value?.changes ?? {}, route => resources.getResource(route).value?.data?.path),
      })
    }
    catch {
      id === request && clearView('failed')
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
    total.value = 0
    timesCleared.value++
  }, { flush: 'sync' })
  window.addEventListener('keydown', onKeydown)
  onScopeDispose(() => window.removeEventListener('keydown', onKeydown))

  return { entry, position, total, keptDays, loading, unavailable, notice, preview, viewed, timesCleared, open, load, show, leave, restored }
}

export function useComponentHistory($cwa: Cwa) {
  return $cwa.services.get('componentHistory', () => createComponentHistory($cwa))
}
