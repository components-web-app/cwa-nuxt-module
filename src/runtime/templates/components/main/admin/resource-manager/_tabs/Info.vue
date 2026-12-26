<!-- The manager bar's Info tab: ID, Copy ID, usage and Delete. -->
<script lang="ts" setup>
import { CwaResourceTypes, getPublishedResourceState, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { computed, ref, watch } from 'vue'
import { useNuxtApp } from '#app/nuxt'
import { useCwaResourceManagerTab } from '#cwa/composables/cwa-resource-manager-tab'
import { DEFAULT_TAB_ORDER } from '#cwa/admin/manager-tabs-resolver'
import { isNewResource } from '#cwa/storage/stores/resources/state'
import { hasTrash, trashablePositions, useComponentTrash } from '#cwa/admin/components/component-trash'
import { fetchComponentUsage } from '#cwa/admin/components/component-usage'
import type { ComponentUsage } from '#cwa/admin/components/component-usage'
import type { CwaConfirmChoice, CwaConfirmLine } from '#cwa/types/confirm'
import { announceRemoving } from '#cwa/admin/realtime/remote-deleting'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CopyButton from '#cwa/templates/components/core/ui/CopyButton.vue'
import CwaUiManagerRowDivider from '#cwa/templates/components/ui/ManagerRowDivider.vue'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import { EARLIER_VERSION, publishBlocked } from '#cwa/admin/publish-permission'
import { cantUndo } from '#cwa/admin/dialogs/cant-undo'
import { unlessStopped } from '#cwa/events/cwa-events'
import type { CwaAction } from '#cwa/events/event-map'

const { exposeMeta, iri, $cwa, resource } = useCwaResourceManagerTab({
  name: 'Info',
  order: DEFAULT_TAB_ORDER + 1,
})

defineExpose(exposeMeta)

const { vueApp } = useNuxtApp()
const { moveToTrash } = useComponentTrash($cwa)
const disableButton = ref(false)
const blocked = computed(() => publishBlocked($cwa))
const usage = ref<ComponentUsage>()

const isPersistedComponent = computed(() => !!iri.value
  && getResourceTypeFromIri(iri.value) === CwaResourceTypes.COMPONENT
  && resource.value?.data?._metadata?.persisted !== false)

watch([iri, isPersistedComponent], async ([currentIri, persisted]) => {
  usage.value = undefined
  if (!currentIri || !persisted) {
    return
  }
  const fetched = await fetchComponentUsage($cwa, currentIri)
  if (iri.value === currentIri) {
    usage.value = fetched
  }
}, { immediate: true })

type DeleteChoice = 'here' | 'draft' | 'all'
type DraftState = 'live' | 'never' | undefined

interface TrashChoice {
  here: boolean
  all: boolean
}

function placesText(total: number) {
  return total > 1 ? ` from all ${total} places` : ''
}

function deleteLines(total: number, here: boolean, draft: DraftState, trash: TrashChoice): CwaConfirmLine[] {
  const shared = total > 1
  const others = total - 1
  const lines: string[] = []
  if (here) {
    const stays = `It stays in the other ${others === 1 ? 'place' : `${others} places`}.`
    lines.push(trash.here ? `Remove from here moves this place to Trash. ${stays}` : `Remove from here takes it off this location only. ${stays}`)
  }
  if (draft === 'live') {
    lines.push(
      'Permanently delete draft discards the unpublished changes. The live version stays.',
      trash.all
        ? `Move to Trash takes the draft and the live version${placesText(total)}.`
        : `Permanently delete removes the draft and the live version${placesText(total)}.`,
    )
  }
  else if (trash.all) {
    lines.push(`Move to Trash takes it from all ${total} places. Each place can be restored on its own.`)
  }
  else if (draft === 'never') {
    lines.push(`Permanently delete removes ${shared ? `it from all ${total} places` : 'the component'}, as there is no live version to keep.`)
  }
  else {
    lines.push(`Permanently delete removes it from all ${total} places.`)
  }
  const undo = trash.all
    ? (draft === 'live' ? 'Deleting the draft can\'t be undone.' : undefined)
    : draft === 'live'
      ? (here ? 'Neither delete can be undone.' : 'Neither can be undone.')
      : (here ? 'Deleting can\'t be undone.' : 'This can\'t be undone.')
  return [...lines.map(text => ({ text })), ...(undo ? [cantUndo(undo)] : [])]
}

async function chooseDelete(componentIri: string, total: number, here: boolean, draft: DraftState, trash: TrashChoice, work: (choice: DeleteChoice) => Promise<void>) {
  const { confirmChoice, editingNotice } = await import('#cwa/admin/dialogs/resource-confirm')
  const notice = await editingNotice($cwa, componentIri)
  const shared = total > 1
  const choices = [...(here ? ['here' as const] : []), ...(draft === 'live' ? ['draft' as const] : [])]
  const labels: Record<'here' | 'draft', string> = { here: 'Remove from here', draft: 'Permanently delete draft' }
  const state = draft === 'live' ? 'has unpublished changes' : draft === 'never' ? 'has never been published' : undefined
  const slots = { extra: choices[0], alternative: choices[1], go: draft === 'live' ? 'all' : undefined }
  const refused = Object.fromEntries(Object.entries(slots).filter(([, chosen]) => chosen === 'here' || chosen === 'all').map(([slot]) => [slot, blocked.value]))
  const chosen = (choice: CwaConfirmChoice): DeleteChoice => choice === 'extra' ? choices[0]! : choice === 'alternative' ? choices[1]! : 'all'
  await confirmChoice(vueApp, {
    title: 'Delete this component?',
    description: shared ? `It is used in ${total} places${state ? ` and ${state}` : ''}.` : `It ${state}.`,
    keep: 'Cancel',
    ...(choices[0] ? { extra: labels[choices[0]] } : {}),
    ...(choices[0] === 'draft' ? { extraTone: 'danger' as const } : {}),
    ...(choices[1] ? { alternative: labels[choices[1]], alternativeTone: 'danger' as const } : {}),
    go: trash.all ? 'Move to Trash' : 'Permanently delete',
    lines: [
      ...(notice ? [{ text: notice }] : []),
      ...deleteLines(total, here, draft, trash),
    ],
    ...(blocked.value ? { blocked: refused } : {}),
    work: choice => work(chosen(choice)),
  })
}

function removeFromLocation(positionIri: string, groupIri?: string) {
  const property: string | undefined = $cwa.resources.getResource(positionIri).value?.data?.pageDataProperty
  const pageDataIri = property ? $cwa.resources.pageDataIriOf(positionIri).value : undefined
  if (property && pageDataIri) {
    return $cwa.resourcesManager.updateResource({
      endpoint: pageDataIri,
      data: { [property]: null },
      refreshEndpoints: [positionIri],
    })
  }
  if (!groupIri) {
    return $cwa.resourcesManager.deleteResource({ endpoint: positionIri, refreshEndpoints: [] }, true)
  }
  return $cwa.resourcesManager.queueComponentGroupWrite(groupIri, () => $cwa.resourcesManager.deleteResource({
    endpoint: positionIri,
    refreshEndpoints: [groupIri],
  }, true))
}

function lateDrafts(liveIri: string, linked: Set<string>, refreshEndpoints: string[]) {
  const components = refreshEndpoints
    .filter(at => getResourceTypeFromIri(at) === CwaResourceTypes.COMPONENT_POSITION)
    .map(at => $cwa.resources.getResource(at).value?.data)
    .filter(position => position && !position.pageDataProperty)
    .map(position => position?.component)
    .filter((component): component is string => typeof component === 'string' && component !== liveIri)
  return [...new Set(components)].filter(component => linked.has(component) || $cwa.resources.getResource(component).value?.data?.publishedResource === liveIri)
}

async function deleteEverywhere(draftIri: string | undefined, live: string) {
  const draft = draftIri ?? $cwa.resources.findAllPublishableIris(live).find(at => at !== live)
  const refreshEndpoints = $cwa.resources.getRefreshEndpointsForDelete(live)
  if (draft) {
    await $cwa.resourcesManager.deleteResource({ endpoint: draft, refreshEndpoints: [] }, true)
    if ($cwa.resources.getResource(draft).value?.data) {
      return false
    }
  }
  const linked = new Set<string>()
  const stopLinking = watch(() => $cwa.resources.findAllPublishableIris(live), iris => iris.forEach(at => at !== live && at !== draft && linked.add(at)), { immediate: true, flush: 'sync' })
  const result = await $cwa.resourcesManager.deleteResource({ endpoint: live, refreshEndpoints }, true).finally(stopLinking)
  if (result === false) {
    return false
  }
  for (const late of lateDrafts(live, linked, refreshEndpoints)) {
    await $cwa.resourcesManager.deleteResource({ endpoint: late, refreshEndpoints }, true)
  }
  return result
}

type DeleteOutcome = false | { gone: true } | { keptLive: string } | { removedPosition: string }

function gone(result: unknown): DeleteOutcome {
  return result === false ? false : { gone: true }
}

async function whileDeleting(componentIri: string, tellOthers: boolean, action: CwaAction & { name: 'delete' }, work: () => Promise<DeleteOutcome>) {
  const release = $cwa.resourcesManager.holdEdits(componentIri, 'deleting')
  const ended = tellOthers && getResourceTypeFromIri(componentIri) === CwaResourceTypes.COMPONENT ? announceRemoving($cwa, componentIri, !!action.recoverable) : undefined
  try {
    return await $cwa.events.run(action, async () => {
      await $cwa.resourcesManager.settleAll(componentIri).catch(() => undefined)
      return await work()
    }, { refused: outcome => outcome === false }).catch(unlessStopped(false as const))
  }
  finally {
    release()
    ended?.()
  }
}

async function deleteSelected(componentIri: string): Promise<DeleteOutcome> {
  const positionIri = $cwa.admin.resourceStackManager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_POSITION)
  const used = isPersistedComponent.value ? await fetchComponentUsage($cwa, componentIri) : undefined
  const total = used?.total ?? 0
  const trashable = total && !blocked.value && await hasTrash($cwa) ? trashablePositions(used) : new Set<string>()
  const trash = { here: !!positionIri && trashable.has(positionIri), all: total > 0 && trashable.size === total }
  const name = $cwa.admin.resourceStackManager.currentStackItem.value?.displayName || 'Component'
  const publishedResource = resource.value?.data?.publishedResource
  const isDraft = getPublishedResourceState(resource.value ?? {}) === false
  const liveIri = isDraft && typeof publishedResource === 'string' ? publishedResource : undefined
  const draftIri = isDraft ? componentIri : $cwa.resources.findAllPublishableIris(componentIri).find(at => at !== componentIri)
  const live = liveIri ?? (isDraft ? undefined : componentIri)
  const here = !!positionIri && total > 1
  const draft: DraftState = live && draftIri ? 'live' : isDraft ? 'never' : undefined

  const run = async (choice: DeleteChoice): Promise<DeleteOutcome> => {
    if (choice === 'all' && trash.all) {
      return gone(await moveToTrash(componentIri, name, [...trashable]))
    }
    if (choice === 'all') {
      return gone(live ? await deleteEverywhere(draftIri, live) : await $cwa.resourcesManager.deleteResource({ endpoint: componentIri, refreshEndpoints: $cwa.resources.getRefreshEndpointsForDelete(componentIri) }, true))
    }
    if (choice === 'draft' && live && draftIri) {
      await $cwa.resourcesManager.deleteResource({ endpoint: draftIri, refreshEndpoints: $cwa.resources.getRefreshEndpointsForDelete(draftIri) }, true)
      return { keptLive: live }
    }
    if (choice === 'here' && positionIri) {
      const removed = trash.here
        ? await moveToTrash(componentIri, name, [positionIri])
        : await removeFromLocation(positionIri, $cwa.admin.resourceStackManager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_GROUP))
      return removed === false ? false : { removedPosition: positionIri }
    }
    return false
  }
  const done: { outcome: DeleteOutcome } = { outcome: false }
  const actionOf = (choice: DeleteChoice) => {
    const targetIri = choice === 'draft' ? draftIri : choice === 'here' ? positionIri : componentIri
    const recoverable = choice === 'all' ? trash.all : choice === 'here' && trash.here
    return { name: 'delete' as const, iri: live ?? componentIri, targetIri: targetIri ?? componentIri, recoverable }
  }
  const work = async (choice: DeleteChoice) => {
    const { name: _name, ...action } = actionOf(choice)
    done.outcome = await whileDeleting(componentIri, choice !== 'here', { name: 'delete', ...action }, () => run(choice))
    done.outcome === false || $cwa.events.tell('cwa:resource:deleted', action)
  }

  if (trash.all && !here && draft !== 'live') {
    await work('all')
  }
  else if (!here && !draft) {
    const { confirmResourceAction } = await import('#cwa/admin/dialogs/resource-confirm')
    await confirmResourceAction(vueApp, 'delete', componentIri, () => work('all'))
  }
  else {
    await chooseDelete(componentIri, total, here, draft, trash, work)
  }
  return done.outcome
}

async function handleDelete() {
  if (!iri.value) {
    return
  }
  if (isAddingNew.value) {
    if (await $cwa.resourcesManager.confirmDiscardAddingResource()) {
      $cwa.admin.emptyStack()
    }
    return
  }

  disableButton.value = true
  const stackManager = $cwa.admin.resourceStackManager
  try {
    const deleting = iri.value
    const deleted = new Set($cwa.resources.findAllPublishableIris(deleting))
    const deletedPositions = new Set<string>([...deleted].flatMap(at => $cwa.resources.getResource(at).value?.data?.componentPositions ?? []))
    const result = await deleteSelected(deleting)
    if (!result) {
      return
    }
    const current = stackManager.currentStackItem.value?.iri
    const selectsComponent = !!current && deleted.has(current)
    const selectsDeleted = selectsComponent || (!!current && deletedPositions.has(current))
    if ('keptLive' in result && result.keptLive === deleting) {
      stackManager.forcePublishedVersion.value = undefined
      return
    }
    if ('keptLive' in result && !$cwa.resources.getResource(deleting).value?.data) {
      stackManager.followPublished(deleting, result.keptLive)
      if (selectsComponent) {
        stackManager.forcePublishedVersion.value = undefined
      }
      return
    }
    const removedHere = 'removedPosition' in result && stackManager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_POSITION) === result.removedPosition
    if ('removedPosition' in result ? removedHere : selectsDeleted) {
      $cwa.admin.emptyStack()
    }
  }
  finally {
    disableButton.value = false
  }
}

const isDeleteEnabled = computed(() => {
  if (!iri.value) {
    return false
  }
  if (getResourceTypeFromIri(iri.value) === CwaResourceTypes.COMPONENT_GROUP) {
    return !$cwa.admin.resourceStackManager.isComponentGroupDisabled(iri.value, resource.value?.data?.location)
  }
  if (
    isAddingNew.value
    || $cwa.admin.resourceStackManager.isEditingLayout.value
    || !$cwa.resources.isDataPage.value
  ) {
    return true
  }
  const groupIri = $cwa.admin.resourceStackManager.getClosestStackItemByType(CwaResourceTypes.COMPONENT_GROUP)
  return $cwa.resources.isPageDataResource(iri.value).value || !!groupIri
})

const deleteBlocked = computed(() => {
  if ($cwa.resources.viewedIri) {
    return EARLIER_VERSION
  }
  if (!blocked.value || !iri.value || isAddingNew.value) {
    return
  }
  const unscheduledDraft = getPublishedResourceState(resource.value ?? {}) === false && !resource.value?.data?.publishedAt
  return unscheduledDraft ? undefined : blocked.value
})

const isAddingNew = computed(() => {
  return isNewResource(iri.value)
})

const deleteLabel = computed(() => {
  return isAddingNew.value ? 'Discard' : 'Delete'
})
</script>

<template>
  <CwaUiManagerTab>
    <CwaUiInput
      :model-value="isAddingNew ? 'New, not saved yet' : iri"
      label="ID"
      width="lg"
      readonly
      data-testid="resource-id"
    />
    <CopyButton
      v-if="!isAddingNew && iri"
      :text="iri"
      label="Copy ID"
      copied="ID copied"
      failed="The ID couldn't be copied"
      data-testid="resource-id-copy"
    />
    <CwaUiBadge
      v-if="usage && usage.total > 1"
      data-testid="resource-usage"
    >
      Used in {{ usage.total }} locations
    </CwaUiBadge>
    <template v-if="isDeleteEnabled">
      <CwaUiManagerRowDivider />
      <span data-testid="component-delete">
        <CwaUiButton
          :label="deleteLabel"
          tone="danger"
          size="sm"
          :loading="disableButton"
          :disabled="disableButton || !!deleteBlocked"
          :disabled-reason="deleteBlocked"
          @click="handleDelete"
        />
      </span>
    </template>
  </CwaUiManagerTab>
</template>
