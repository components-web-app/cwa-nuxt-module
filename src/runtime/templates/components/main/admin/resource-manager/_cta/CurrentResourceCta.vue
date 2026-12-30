<!-- The bar's CTA for a saved resource: Publish or Schedule, with its options menu. -->
<script lang="ts" setup>
import { computed, inject, toRef } from 'vue'
import {
  CwaResourceTypes,
  getPublishedResourceState,
  getResourceTypeFromIri,
} from '#cwa/resources/resource-utils'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { useCwa } from '#cwa/composables/cwa'
import { excerptOf, useCloneMode } from '#cwa/admin/clone/clone-mode'
import type { MoveFrom } from '#cwa/admin/clone/clone-mode'
import { componentGroupCapacity } from '#cwa/resources/component-group-capacity'
import { usePublishState } from '#cwa/admin/saving/publish-state'
import { publishBlocked } from '#cwa/admin/publish-permission'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import type { MenuEntry, MenuItem } from '#cwa/templates/components/core/ui/menu-entries'
import { useAnnounce } from '#cwa/templates/components/core/ui/announce'
import { barActionKey, focusComponent, focusText, focusWhenReady, focusedTextIn, managerBar } from '#cwa/admin/editing/action-focus'
import type { FocusedText } from '#cwa/admin/editing/action-focus'
import { showBarIssue } from '#cwa/admin/editing/inline-editors'

const props = defineProps<{
  currentIri: string
  resource: CwaResource
}>()

const $cwa = useCwa()
const announce = useAnnounce()
const barAction = inject(barActionKey, undefined)

const publish = usePublishState($cwa, toRef(props, 'currentIri'), toRef(props, 'resource'))

const resourceType = computed(() => {
  return props.currentIri ? getResourceTypeFromIri(props.currentIri) : undefined
})

const targetGroupIri = computed(() => {
  if (resourceType.value === CwaResourceTypes.COMPONENT_GROUP) {
    return props.currentIri
  }
  return $cwa.admin.resourceStackManager.resourceStack.value.find(item => getResourceTypeFromIri(item.iri) === CwaResourceTypes.COMPONENT_GROUP)?.iri
})

const targetGroupFull = computed(() => {
  if (!targetGroupIri.value) {
    return false
  }
  return componentGroupCapacity($cwa.resources.getResource(targetGroupIri.value).value?.data).full
})

const isPersistedComponent = computed(() => {
  return resourceType.value === CwaResourceTypes.COMPONENT && props.resource?._metadata?.persisted !== false
})

const closestPositionIri = computed(() => {
  return $cwa.admin.resourceStackManager.resourceStack.value.find(item => getResourceTypeFromIri(item.iri) === CwaResourceTypes.COMPONENT_POSITION)?.iri
})

const moveFrom = computed<MoveFrom | undefined>(() => {
  const positionIri = closestPositionIri.value
  if (!isPersistedComponent.value || !positionIri) {
    return
  }
  const position = $cwa.resources.getResource(positionIri).value?.data
  const property: string | undefined = position?.pageDataProperty
  if (!property) {
    return position?._metadata?.isDynamicPosition ? undefined : { componentPosition: positionIri }
  }
  const pageData = $cwa.resources.pageDataIriOf(positionIri).value
  const held = pageData ? $cwa.resources.getResource(pageData).value?.data?.[property] : undefined
  if (!pageData || !held || !$cwa.resources.findAllPublishableIris(props.currentIri).includes(held)) {
    return
  }
  return { pageData, property }
})

const blocked = computed(() => publishBlocked($cwa))

const invalidFields = computed(() => $cwa.resources.findAllPublishableIris(props.currentIri)
  .flatMap(iri => Object.entries($cwa.resources.getResource(iri).value?.fieldStates ?? {}))
  .filter(([, state]) => state.error?.kind === 'invalid')
  .map(([field]) => field))

const invalidReason = computed(() => publish.action.value && invalidFields.value.length ? 'Fix the field that can’t be saved first' : undefined)

function showFieldToFix() {
  showBarIssue($cwa)
}

function blockedItem(item: MenuItem): MenuItem {
  return blocked.value ? { ...item, disabled: true, disabledReason: blocked.value } : item
}

function capacityReason() {
  const group = targetGroupIri.value ? $cwa.resources.getResource(targetGroupIri.value).value?.data : undefined
  const { count, max } = componentGroupCapacity(group)
  return `This group is full: ${count} of ${max} components.`
}

const buttonOptions = computed<MenuEntry[]>(() => {
  const ops: MenuEntry[] = []

  if (publish.scheduledAt.value) {
    ops.push({ group: null, items: [blockedItem({ label: 'Cancel schedule', value: 'cancel-schedule' })] })
  }

  const addsNext = resourceType.value === CwaResourceTypes.COMPONENT_POSITION || resourceType.value === CwaResourceTypes.COMPONENT
  const addsInGroup = resourceType.value === CwaResourceTypes.COMPONENT_GROUP
  if (addsNext || addsInGroup) {
    ops.push({
      group: null,
      items: targetGroupFull.value
        ? [{ label: addsNext ? 'Add before or after' : 'Add to start or end', value: 'add-full', disabled: true, disabledReason: capacityReason() }]
        : addsNext
          ? [{ label: 'Add before', value: 'add-before' }, { label: 'Add after', value: 'add-after' }]
          : [{ label: 'Add to start', value: 'add-before' }, { label: 'Add to end', value: 'add-after' }],
    })
  }

  const more: MenuItem[] = []
  if (isPersistedComponent.value) {
    more.push(blockedItem({ label: 'Clone', value: 'clone', testId: 'component-menu-clone' }))
  }
  if (moveFrom.value) {
    more.push(blockedItem({ label: 'Move', value: 'move', testId: 'component-menu-move' }))
  }
  more.length && ops.push({ group: null, items: more })

  return ops
})

let pressedWhileTyping: FocusedText | undefined

function notePress() {
  pressedWhileTyping = focusedTextIn($cwa, props.currentIri)
}

async function handleManagerCtaClick() {
  const typing = pressedWhileTyping
  pressedWhileTyping = undefined
  if (blocked.value) {
    return
  }
  const publishing = publish.action.value === 'Publish now'
  const bar = managerBar()
  const saved = await publish.run()
  if (!publishing && saved) {
    announce('Scheduled')
    $cwa.admin.emptyStack()
    focusComponent($cwa, saved['@id'], [bar])
    return
  }
  if (!publishing || !saved || getPublishedResourceState({ data: saved }) !== true) {
    return
  }
  announce('Published')
  if (typing) {
    focusText($cwa, saved['@id'], typing, [bar])
    return
  }
  if (!$cwa.admin.resourceStackManager.showManager.value) {
    focusComponent($cwa, saved['@id'], [bar])
    return
  }
  barAction && focusWhenReady(barAction)
}

function startCloneMode(...args: Parameters<ReturnType<typeof useCloneMode>['start']>) {
  const bar = managerBar()
  useCloneMode($cwa).start(...args)
  $cwa.admin.emptyStack()
  focusWhenReady(() => document.querySelector<HTMLElement>('[data-testid="clone-mode-cancel"]'), [bar])
}

function handleOption({ value }: MenuItem) {
  if (blocked.value && (value === 'cancel-schedule' || value === 'clone' || value === 'move')) {
    return
  }
  if (value === 'cancel-schedule') {
    publish.cancelSchedule()
    return
  }

  if (value === 'add-before' || value === 'add-after') {
    $cwa.resourcesManager.initAddResource(props.currentIri, value === 'add-after', $cwa.admin.resourceStackManager.resourceStack.value)
    return
  }

  const stackItem = $cwa.admin.resourceStackManager.currentStackItem.value
  const origin = { positionIri: closestPositionIri.value, excerpt: excerptOf(stackItem?.domElements.value ?? []) }

  if (value === 'clone') {
    startCloneMode(props.currentIri, stackItem?.displayName, undefined, origin)
  }

  if (value === 'move' && moveFrom.value && closestPositionIri.value) {
    startCloneMode(props.currentIri, stackItem?.displayName, {
      positionIri: closestPositionIri.value,
      fromLayout: $cwa.admin.resourceStackManager.isEditingLayout.value,
      from: moveFrom.value,
    }, origin)
  }
}
</script>

<template>
  <CwaUiButton
    v-if="publish.action.value || buttonOptions.length"
    :label="publish.action.value"
    :short-label="publish.action.value === 'Publish now' ? 'Publish' : undefined"
    variant="solid"
    size="sm"
    large-icon
    stretch
    data-testid="component-menu"
    :options="buttonOptions"
    :loading="publish.saving.value"
    :disabled="!!blocked || !!invalidReason || (publish.action.value === 'Schedule' && !publish.scheduleValue.value)"
    :disabled-reason="blocked ?? invalidReason ?? 'Choose a date first'"
    :on-blocked="!blocked && invalidReason ? showFieldToFix : undefined"
    @pointerdown.capture="notePress"
    @keydown.capture="pressedWhileTyping = undefined"
    @click="handleManagerCtaClick"
    @select="handleOption"
  />
</template>
