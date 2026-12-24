<!-- The resource manager: the manager bar with its tabs and CTA, and the edit mode click handling. -->
<script lang="ts" setup>
import { useSwipeDown } from '#cwa/templates/components/core/ui/swipe-down'
import { matching, prefersReducedMotion, SHEET_QUERY } from '#cwa/templates/components/core/ui/sheet-media'
import LiveRegion from '#cwa/templates/components/core/ui/LiveRegion.vue'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, toRaw, toValue, useId, useTemplateRef, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { consola } from 'consola'
import ResourceLoadingIndicator
  from '../_common/ResourceLoadingIndicator.vue'
import ManagerTabs from './_parts/ManagerTabs.vue'
import ManagerPanel from './_parts/ManagerPanel.vue'
import ResourceManagerContextMenu from './_parts/ResourceManagerContextMenu.vue'
import { useCwa } from '#imports'
import { useTransitions } from '#cwa/composables/internal/transitions'
import type { CwaResourceManagerTabOptions } from '#cwa/composables/cwa-resource-manager-tab'
import type { ManagerTab } from '#cwa/types'
import ResourceManagerCtaButton
  from '#cwa/templates/components/main/admin/resource-manager/_cta/ResourceManagerCtaButton.vue'
import AddComponentDialog
  from '#cwa/templates/components/main/admin/resource-manager/_parts/AddComponentDialog.vue'
import { useDataResolver } from '#cwa/templates/components/main/admin/resource-manager/_parts/data-resolver'
import { useCloneMode } from '#cwa/admin/clone/clone-mode'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import BarSummary from '#cwa/templates/components/core/admin/BarSummary.vue'
import { createAnnouncer } from '#cwa/templates/components/core/ui/announce'
import { announceKey, managerTabMountedKey } from '#cwa/templates/components/core/ui/field-keys'
import { resourceStackLevels } from '#cwa/templates/components/core/ui/resource-stack'
import { listenForLongPress } from '#cwa/admin/editing/long-press'
import { listenForPageFieldKeys, pageFieldAt, pageFieldControl, pageFieldTarget } from '#cwa/admin/editing/page-fields'
import type { PageFieldTarget } from '#cwa/admin/editing/page-fields'
import { BUSY_TEXT, publishBlocked } from '#cwa/admin/publish-permission'
import { registerBarFields } from '#cwa/admin/saving/write-violations'
import type { ResourceStackItem } from '#cwa/admin/resource-stack-manager'
import { useOneBar } from '#cwa/admin/editing/one-bar'
import { followSelection, managerPanelOf } from '#cwa/admin/editing/manager-panel'
import BarTab from '#cwa/templates/components/core/admin/BarTab.vue'
import { holdScrollPadding } from '#cwa/admin/editing/scroll-padding'
import { holdKeyboard } from '#cwa/admin/editing/keyboard-hold'
import { editClickPoints, openedByTap, replayEditClick } from '#cwa/admin/editing/edit-on-click'
import { clickedControl } from '#cwa/admin/editing/clicked-control'
import { decideEditClick, decidePageFieldClick, isKeyboardClick } from '#cwa/admin/editing/edit-click'
import { componentGroupCapacity } from '#cwa/resources/component-group-capacity'
import type { EditPoints } from '#cwa/admin/editing/edit-on-click'
import { barActionKey } from '#cwa/admin/editing/action-focus'
import { isTypedField } from '#cwa/admin/editing/keyboard-inset'
import { inSelectedComponent } from '#cwa/admin/editing/manageable-instances'
import { useKeyboardScroller } from '#cwa/admin/editing/keyboard-scroller'

const ComponentUsageBadge = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_cta/ComponentUsageBadge.vue'))
const VersionCta = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_cta/VersionCta.vue'))
const SharedInstancesHighlight = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/SharedInstancesHighlight.vue'))
const PeerOutlines = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/PeerOutlines.vue'))
const ClonePlacementMenu = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/ClonePlacementMenu.vue'))
const HoverOutline = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/HoverOutline.vue'))
const PageFieldSettings = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/PageFieldSettings.vue'))
const DraftMarkers = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/DraftMarkers.vue'))
const LinkMenu = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_parts/LinkMenu.vue'))

const $cwa = useCwa()
const { slideUp } = useTransitions()
const currentStackItem = $cwa.admin.resourceStackManager.currentStackItem
const spacer = useTemplateRef<HTMLElement | null>('spacer')
const managerHolder = useTemplateRef<HTMLElement | null>('managerHolder')
const managerBar = useTemplateRef<HTMLElement | null>('managerBar')
const managerGrip = useTemplateRef<HTMLElement | null>('managerGrip')
const onPhone = matching(SHEET_QUERY)
const keyboardScroller = useKeyboardScroller(() => managerBar.value, () => spacer.value, () => $cwa.admin.isEditing, node => inSelectedComponent($cwa, node))
const barTransition = computed(() => onPhone.value ? {} : slideUp)
const barSwipe = useSwipeDown(() => managerBar.value ?? undefined, () => {
  managerBar.value?.style.setProperty('translate', '0 100%')
  endTyping()
  $cwa.admin.emptyStack()
})
function endTyping() {
  const focused = document.activeElement
  isTypedField(focused) && focused.blur()
}
const END_TYPING_AFTER = 100
let endTypingTimer: ReturnType<typeof setTimeout> | undefined
watch(currentStackItem, (selected) => {
  clearTimeout(endTypingTimer)
  if (!selected && onPhone.value) {
    endTypingTimer = setTimeout(() => (document.activeElement as HTMLElement | null)?.isContentEditable && endTyping(), END_TYPING_AFTER)
  }
})
onBeforeUnmount(() => clearTimeout(endTypingTimer))
const barStyle = computed(() => ({
  ...(keyboardScroller.inset.value ? { paddingBottom: `${keyboardScroller.inset.value}px` } : {}),
  ...(barSwipe.offset.value === undefined ? {} : { translate: `0px ${barSwipe.offset.value}px` }),
}))
watch(() => $cwa.admin.resourceStackManager.showManager.value, (open) => {
  if (open) {
    barSwipe.reset()
  }
})

function endBarSwipe(event: PointerEvent) {
  barSwipe.end(event, prefersReducedMotion())
}
const panel = managerPanelOf($cwa)
const panelSwapping = ref(false)
watch(currentStackItem, (selected) => {
  const before = panel.value
  followSelection($cwa, selected)
  panelSwapping.value = !!(before && selected && !panel.value)
})
onBeforeUnmount(() => panel.value?.close())

function barEntry() {
  return panel.value
    ? managerHolder.value?.querySelector<HTMLElement>('[data-testid="manager-panel-back"]')
    : document.getElementById(`${tabsId}-tab-${selectedIndex.value}`)
}

const allTabsMeta = ref<CwaResourceManagerTabOptions[]>([])
const selectedIndex = ref(0)
const tabsId = useId()
const tabsLabel = computed(() => currentStackItem.value?.displayName ? `${currentStackItem.value.displayName} settings` : 'Settings')
const isOpen = ref(false)
const contextPoint = shallowRef<{ x: number, y: number, key: number }>()
let contextKey = 0
const managerTabs = useTemplateRef<typeof ManagerTabs | null>('managerTabs')
const currentManagerTabs = ref<ManagerTab[] | undefined>()
const cachedPosition = { top: 0, left: 0 }
let mousedownTarget: null | EventTarget = null
let mousedownPoint = { x: 0, y: 0 }
const editClicks = new WeakMap<Event, EditPoints>()
const cloneMode = useCloneMode($cwa)
type ClickedTarget = { stack: ResourceStackItem[], type: 'page' | 'layout', point: { x: number, y: number }, link?: HTMLAnchorElement, key: number }
const cloneTarget = shallowRef<ClickedTarget>()
const linkTarget = shallowRef<ClickedTarget & { link: HTMLAnchorElement, marked?: HTMLElement, edit?: EditPoints }>()
const pageSettings = shallowRef<PageFieldTarget>()
let clickedTargetKey = 0
const { oneBar, managerTucked, show: showBar } = useOneBar($cwa)
const managerTab = useTemplateRef<InstanceType<typeof BarTab> | null>('managerTab')
const scrollPaddingBottom = holdScrollPadding('bottom')
const announcer = createAnnouncer()
provide(announceKey, announcer.announce)
watch(() => {
  const selected = $cwa.admin.resourceStackManager.currentIri.value
  return selected ? $cwa.resourcesManager.isBusy(selected) : false
}, busy => busy && announcer.announce(BUSY_TEXT[busy]))
provide(barActionKey, barAction)

type ContextPosition = {
  top: number
  left: number
}

function showDefaultContext({ top, left }: ContextPosition) {
  const difference = {
    top: Math.abs(top - cachedPosition.top),
    left: Math.abs(left - cachedPosition.left),
  }
  return isOpen.value && difference.top < 10 && difference.left < 10
}

function openContext({ top, left }: ContextPosition) {
  cachedPosition.top = top
  cachedPosition.left = left
  contextPoint.value = { x: left, y: top, key: ++contextKey }
  isOpen.value = true
}

function contextMenuHandler(e: MouseEvent, type: 'page' | 'layout') {
  if (cloneMode.source.value) {
    isOpen.value = false
    $cwa.admin.resourceStackManager.resetStack(true)
    return
  }
  const pos: ContextPosition = {
    top: e.clientY,
    left: e.clientX,
  }
  if (showDefaultContext(pos) || !$cwa.admin.isEditing || !$cwa.admin.resourceStackManager.isContextPopulating.value) {
    isOpen.value = false
    return
  }
  completeStack(e, type, true)
  if (!resourceStackLevels($cwa.admin.resourceStackManager.contextStack.value).length) {
    isOpen.value = false
    return
  }
  e.preventDefault()
  openContext(pos)
}

function closeContextMenu(e: MouseEvent) {
  isOpen.value = false
  completeStack(e, undefined, true)
}

function mousedownHandler(e: MouseEvent) {
  mousedownTarget = e.target
  mousedownPoint = { x: e.clientX, y: e.clientY }
}

function markEditClick(e: MouseEvent) {
  const stackManager = $cwa.admin.resourceStackManager
  if (!$cwa.admin.isEditing || isKeyboardClick(e) || cloneMode.source.value || stackManager.isModuleSelect || pageFieldAt($cwa, e.target)) {
    return
  }
  const points = editClickPoints(e, { target: mousedownTarget, ...mousedownPoint })
  if (!points) {
    return
  }
  points.end && window.getSelection()?.removeAllRanges()
  editClicks.set(e, points)
}

function clickedLink(e: MouseEvent) {
  if (!$cwa.navigationDisabled || $cwa.admin.resourceStackManager.isModuleSelect || !(e.target instanceof Element)) {
    return
  }
  const control = clickedControl(e.target)
  return control instanceof HTMLAnchorElement ? control : undefined
}

function clickPoint(e: MouseEvent, link?: HTMLAnchorElement) {
  const anchor = link ?? e.target
  if (!isKeyboardClick(e) || !(anchor instanceof Element)) {
    return { x: e.clientX, y: e.clientY }
  }
  const box = anchor.getBoundingClientRect()
  return { x: box.left, y: Math.min(box.bottom, window.innerHeight) }
}

function barAction() {
  const pin = managerHolder.value?.querySelector('[data-testid="manager-pin"]')
  const cta = pin?.querySelector<HTMLElement>('[data-testid="component-menu"]')
  const action = cta?.matches('button') ? cta : cta?.querySelector<HTMLElement>('button:not([disabled])')
  return action ?? pin?.querySelector<HTMLElement>('[data-testid="bar-summary"]') ?? undefined
}

function openPageField(marked: HTMLElement) {
  if (cloneMode.source.value) {
    return false
  }
  pageSettings.value = pageFieldTarget($cwa, marked)
  return !!pageSettings.value
}

function editLinkedPageField() {
  const { link, marked } = linkTarget.value!
  link.focus({ preventScroll: true })
  openPageField(marked!)
}

function clickPageField(e: MouseEvent, type: 'page' | 'layout') {
  const stackManager = $cwa.admin.resourceStackManager
  const marked = $cwa.admin.isEditing && !stackManager.isModuleSelect && !cloneMode.source.value ? pageFieldAt($cwa, e.target) : undefined
  if (!marked) {
    return false
  }
  const { link, ownControl } = pageFieldControl(marked, e.target as Element)
  link && e.preventDefault()
  const selectingText = stackManager.hasActiveTextSelection()
  if (!selectingText) {
    completeStack(e, undefined)
    stackManager.restorePreviousStack()
  }
  const action = decidePageFieldClick({ ownControl, link: !!link, keyboard: isKeyboardClick(e), selectingText, pressedElsewhere: e.target !== mousedownTarget })
  if (action === 'link') {
    linkTarget.value = { stack: [], type, point: clickPoint(e, link), link: link!, marked, key: ++clickedTargetKey }
  }
  action === 'open' && openPageField(marked)
  return true
}

async function clickHandler(e: MouseEvent, type: 'page' | 'layout') {
  if ($cwa.admin.resourceStackManager.isReplay || clickPageField(e, type)) {
    return
  }
  const edit = editClicks.get(e)
  const anchor = clickedLink(e)
  anchor && e.preventDefault()
  const link = edit?.end ? undefined : anchor
  const stackManager = $cwa.admin.resourceStackManager
  const action = decideEditClick({
    pressedElsewhere: e.target !== mousedownTarget,
    populating: stackManager.isPopulating.value,
    link: !!link,
    keyboard: isKeyboardClick(e),
    cloning: !!cloneMode.source.value,
  })
  if (action === 'ignore') {
    return
  }
  completeStack(e, type)
  if (action === 'select') {
    const sameScope = stackManager.isEditingLayout.value === (type === 'layout')
    const keyboard = edit && sameScope && !openedByTap(edit) ? holdKeyboard(edit.end ?? edit.start) : undefined
    const selected = await stackManager.selectStackIndex(0, false)
    if (selected && edit) {
      replayEditClick(stackManager, edit, undefined, keyboard)
    }
    else {
      keyboard?.release()
    }
    selected && addToEmptyGroup(e)
    return
  }
  const stack = [...stackManager.resourceStack.value]
  stackManager.restorePreviousStack()
  if (!stack.length && !link) {
    return
  }
  const target = { stack, type, point: clickPoint(e, link), link, key: ++clickedTargetKey }
  if (action === 'place') {
    cloneTarget.value = target
    return
  }
  if (stack.length && !await stackManager.switchScope(type)) {
    return
  }
  linkTarget.value = { ...target, link: link!, edit }
}

function addToEmptyGroup(e: MouseEvent) {
  const plus = e.target instanceof Element ? e.target.closest('[data-cwa-add-to-group]') : null
  const groupIri = plus?.getAttribute('data-cwa-add-to-group')
  const stackManager = $cwa.admin.resourceStackManager
  if (!groupIri || plus!.getAttribute('aria-disabled') === 'true' || stackManager.currentIri.value !== groupIri || componentGroupCapacity($cwa.resources.getResource(groupIri).value?.data).full) {
    return
  }
  $cwa.resourcesManager.initAddResource(groupIri, true, stackManager.resourceStack.value)
}

function completeStack(e: MouseEvent, type: undefined | 'page' | 'layout', isContext: boolean = false) {
  $cwa.admin.resourceStackManager.completeStack({ clickTarget: e.target }, isContext, type)
}

function selectTab(index: number) {
  selectedIndex.value = index
}

const currentFieldStates = computed(() => {
  const iri = currentStackItem.value?.iri
  return iri ? $cwa.resources.getResource(iri).value?.fieldStates : undefined
})

function showTabOf(field: string) {
  const index = allTabsMeta.value.findIndex(meta => (meta as { fields?: string[] } | null)?.fields?.includes(field))
  if (index === -1 || managerHolder.value?.querySelector(`[data-testid="manager-panel"] [data-cwa-field="${field}"]`)) {
    return
  }
  panel.value?.close()
  managerTabs.value?.selectOriginal(index)
}

const unregisterBarFields = registerBarFields($cwa, {
  iri: () => $cwa.admin.resourceStackManager.showManager.value ? $cwa.admin.resourceStackManager.currentIri.value : undefined,
  fields: () => managerTabs.value?.fieldsInOrder() ?? [],
  show: showTabOf,
})

async function showField(field: string) {
  showTabOf(field)
  await nextTick()
  managerHolder.value?.querySelector<HTMLElement>(`[data-cwa-field="${field}"] :is(input, button, [role="switch"])`)?.focus()
}

const showSharedInstances = computed(() => {
  const iri = currentStackItem.value?.iri
  return !!iri
    && $cwa.admin.resourceStackManager.showManager.value
    && !cloneMode.source.value
    && getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT
})

const showAdmin = computed(() => {
  return $cwa.auth.canEdit.value
})

const showSpacer = computed(() => {
  return ($cwa.admin.resourceStackManager.showManager.value && !!currentStackItem)
})

const selectedTab = computed(() => {
  if (allTabsMeta.value.includes(undefined as never)) {
    return
  }
  const tab = currentStackItem.value?.managerTabs?.[selectedIndex.value]
  return tab ? toRaw(tab) : tab
})

const shownTab = useTemplateRef<ComponentPublicInstance>('shownTab')
const tabHolder = useTemplateRef<HTMLElement>('tabHolder')
if (import.meta.env.DEV) {
  const kitRows = new Set<HTMLElement>()
  provide(managerTabMountedKey, (row) => {
    kitRows.add(row)
    return () => kitRows.delete(row)
  })
  const warned = new Set<unknown>()
  watch(shownTab, async () => {
    await nextTick()
    const instance = shownTab.value
    const tab = selectedTab.value
    const holder = tabHolder.value
    if (!instance || !tab || warned.has(tab) || !holder?.firstElementChild || [...kitRows].some(row => holder.contains(row))) {
      return
    }
    warned.add(tab)
    const name = allTabsMeta.value[selectedIndex.value]?.name ?? instance.$.type.name ?? instance.$.type.__name
    consola.warn(`The manager tab "${name}" should render CwaUiManagerTab at its root, so its fields sit in the manager bar's one row and \`field="…"\` binds to the selected resource.`)
  }, { flush: 'post' })
}

watch([spacer, managerHolder, managerGrip, currentStackItem, selectedIndex, allTabsMeta, managerTucked, managerTab], () => {
  if (!spacer.value || !managerHolder.value || !currentStackItem.value) {
    scrollPaddingBottom.release()
    return
  }
  const newHeight = managerTucked.value ? 0 : managerHolder.value.clientHeight + (managerGrip.value?.clientHeight ?? 0)
  spacer.value.style.height = `${newHeight}px`
  scrollPaddingBottom.set(managerTucked.value ? (managerTab.value?.$el as HTMLElement | undefined)?.clientHeight ?? 0 : newHeight)
  nextTick().then(() => ($cwa.admin.redrawFocus()))
}, {
  flush: 'post',
})

const resolverIri = computed(() => currentStackItem.value?.iri)
const resolverProps = computed(() => {
  return {
    iri: resolverIri.value,
  }
})

useDataResolver(allTabsMeta, {
  components: currentManagerTabs,
  props: resolverProps,
  propsValidator: (props: typeof resolverProps.value) => {
    return !!props.iri
  },
})

watch(currentStackItem, (newCurrent, oldCurrent) => {
  if (oldCurrent && newCurrent && (oldCurrent.iri === newCurrent.iri || $cwa.resources.isIriPublishableEquivalent(oldCurrent.iri, newCurrent.iri))) {
    return
  }
  newCurrent && showBar('manager')
  allTabsMeta.value = []
  managerTabs.value?.resetTabs()
  currentManagerTabs.value = newCurrent?.managerTabs
})

let stopLongPress: (() => void) | undefined
let stopPageFieldKeys: (() => void) | undefined

function onPaneKey(e: KeyboardEvent) {
  if (e.key !== 'F6' || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || !$cwa.admin.isEditing || !currentStackItem.value) {
    return
  }
  const inBar = !!managerHolder.value?.contains(document.activeElement)
  const target = inBar
    ? toValue(currentStackItem.value.domElements)?.find(el => el.hasAttribute('tabindex'))
    : barEntry()
  if (!target) {
    return
  }
  e.preventDefault()
  if (inBar || !managerTucked.value) {
    target.focus()
    return
  }
  showBar('manager')
  nextTick(() => target.focus())
}

function redrawWhenShown() {
  document.visibilityState === 'visible' && $cwa.admin.redrawFocus()
}

onMounted(() => {
  window.addEventListener('mousedown', mousedownHandler)
  document.addEventListener('click', markEditClick, true)
  window.addEventListener('resize', $cwa.admin.redrawFocus, false)
  window.addEventListener('focus', $cwa.admin.redrawFocus)
  document.addEventListener('visibilitychange', redrawWhenShown)
  document.addEventListener('keydown', onPaneKey)
  watch(() => $cwa.admin.isEditing, (editing) => {
    document.documentElement.toggleAttribute('data-cwa-editing', editing)
    stopLongPress?.()
    stopLongPress = editing ? listenForLongPress(document) : undefined
  }, { immediate: true })
  watch(() => $cwa.admin.isEditing && !publishBlocked($cwa), (opensPageFields) => {
    stopPageFieldKeys?.()
    stopPageFieldKeys = opensPageFields ? listenForPageFieldKeys(openPageField) : undefined
  }, { immediate: true })
})

onBeforeUnmount(() => {
  unregisterBarFields()
  scrollPaddingBottom.release()
  document.documentElement.removeAttribute('data-cwa-editing')
  window.removeEventListener('mousedown', mousedownHandler)
  document.removeEventListener('click', markEditClick, true)
  window.removeEventListener('resize', $cwa.admin.redrawFocus)
  window.removeEventListener('focus', $cwa.admin.redrawFocus)
  document.removeEventListener('visibilitychange', redrawWhenShown)
  document.removeEventListener('keydown', onPaneKey)
  stopLongPress?.()
  stopLongPress = undefined
  stopPageFieldKeys?.()
  stopPageFieldKeys = undefined
})

defineExpose({
  clickHandler,
  contextMenuHandler,
  closeContextMenu,
})
</script>

<template>
  <div
    v-if="showSpacer"
    id="cwa-manager-spacer"
    ref="spacer"
    class="cwa:relative"
  />
  <Transition v-bind="barTransition">
    <div
      v-if="$cwa.admin.resourceStackManager.showManager.value"
      ref="managerBar"
      class="cwa:admin-font cwa:@container cwa:fixed cwa:bottom-0 cwa:z-manager cwa:w-full cwa:bg-surface cwa:text-fg cwa:shadow-[0_-8px_24px_rgb(0_0_0/0.18)] cwa:pointer-coarse:[--cwa-spacing-manager:7rem] cwa:after:absolute cwa:after:inset-x-0 cwa:after:top-full cwa:after:h-[50vh] cwa:after:bg-surface cwa:transition-[translate,padding-bottom,opacity] cwa:duration-(--cwa-duration-base) cwa:ease-out cwa:motion-reduce:transition-none"
      data-testid="manager-bar"
      role="region"
      :aria-label="tabsLabel"
      :class="{ 'cwa:translate-y-full': managerTucked, 'cwa:transition-none': barSwipe.dragging.value, 'cwa:opacity-0 cwa:pointer-events-none': keyboardScroller.hidden.value }"
      :style="barStyle"
      @click.stop
      @pointermove="barSwipe.move"
      @pointerup="endBarSwipe"
      @pointercancel="endBarSwipe"
    >
      <div
        v-if="onPhone"
        ref="managerGrip"
        aria-hidden="true"
        data-testid="manager-grip"
        class="cwa:absolute cwa:inset-x-0 cwa:bottom-full cwa:flex cwa:h-6 cwa:touch-none cwa:select-none cwa:items-center cwa:justify-center cwa:bg-surface/80 cwa:shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--cwa-color-line)_60%,transparent)] cwa:backdrop-blur-xs"
        @pointerdown="barSwipe.start($event)"
      >
        <div class="cwa:h-1 cwa:w-10 cwa:bg-fg-muted" />
      </div>
      <BarTab
        v-if="oneBar && allTabsMeta.length"
        ref="managerTab"
        label="Settings bar"
        side="bottom"
        :expanded="!managerTucked"
        :controls="`${tabsId}-bar`"
        data-testid="manager-tab-button"
        @click="showBar(managerTucked ? 'manager' : 'header')"
      />
      <div
        v-if="allTabsMeta.length"
        :id="`${tabsId}-bar`"
        ref="managerHolder"
        :inert="managerTucked || undefined"
        class="cwa:relative cwa:grid cwa:min-h-manager cwa:grid-cols-[minmax(0,1fr)_auto] cwa:grid-rows-[var(--cwa-spacing-manager-tabs)_minmax(var(--cwa-spacing-manager-row),auto)] cwa:[--cwa-spacing-manager-tabs:calc(var(--cwa-spacing-control)+2*var(--cwa-spacing-cta-inset)+1px)] cwa:pointer-coarse:[--cwa-spacing-manager-tabs:calc(var(--cwa-spacing-hit)+1px)] cwa:[--cwa-spacing-manager-row:calc(var(--cwa-spacing-manager)-var(--cwa-spacing-manager-tabs))] cwa:pointer-coarse:[--cwa-spacing-cta-inset:0px] cwa:@max-[40rem]:[--cwa-spacing-cta-inset:0px]"
      >
        <ResourceLoadingIndicator
          class="cwa:absolute cwa:bottom-full cwa:left-0 cwa:z-notifications"
          data-testid="manager-saving-line"
        />
        <Transition
          :leave-active-class="panelSwapping ? 'cwa:panel-swap' : 'cwa:panel-leave'"
          :duration="{ enter: 0, leave: panelSwapping ? 400 : 150 }"
          @after-leave="panelSwapping = false"
        >
          <ManagerPanel
            v-if="panel"
            :key="panel.key"
            :panel="panel"
            :entry="barEntry"
            :swapped="panelSwapping"
          />
        </Transition>
        <div
          data-cwa-panel-covers
          :inert="!!panel || undefined"
          class="cwa:min-w-0 cwa:shadow-[inset_0_-1px_0_var(--cwa-color-line)]"
        >
          <ManagerTabs
            ref="managerTabs"
            class="cwa:box-border cwa:pt-cta-inset cwa:pb-[calc(var(--cwa-spacing-cta-inset)+1px)]"
            :tabs="allTabsMeta"
            :field-states="currentFieldStates"
            :id-prefix="tabsId"
            :label="tabsLabel"
            @click="selectTab"
          />
        </div>
        <div
          class="cwa:flex cwa:h-manager-tabs cwa:items-center cwa:gap-cta-inset cwa:pt-cta-inset cwa:pr-cta-inset cwa:pb-[calc(var(--cwa-spacing-cta-inset)+1px)] cwa:pl-[calc(1px+var(--cwa-spacing-cta-inset))] cwa:shadow-[inset_1px_0_0_var(--cwa-color-line),inset_0_-1px_0_var(--cwa-color-line)]"
          data-testid="manager-pin"
        >
          <VersionCta v-if="$cwa.resources.viewedIri" />
          <template v-else>
            <BarSummary @show="showField" />
            <ComponentUsageBadge />
            <ResourceManagerCtaButton />
          </template>
        </div>
        <div
          :id="`${tabsId}-panel`"
          ref="tabHolder"
          role="tabpanel"
          data-cwa-panel-covers
          :inert="!!panel || undefined"
          :aria-labelledby="`${tabsId}-tab-${selectedIndex}`"
          data-testid="manager-tab-panel"
          class="cwa:col-span-2 cwa:grid cwa:min-w-0"
        >
          <component
            :is="selectedTab"
            v-if="selectedTab"
            ref="shownTab"
            class="cwa:flex cwa:w-full cwa:min-w-0 cwa:items-center cwa:px-row-x"
          />
        </div>
      </div>
    </div>
  </Transition>
  <LiveRegion
    data-testid="bar-live-region"
    :message="announcer.message.value"
  />
  <ResourceManagerContextMenu
    v-if="showAdmin"
    v-model="isOpen"
    :point="contextPoint"
  />
  <AddComponentDialog />
  <SharedInstancesHighlight v-if="showSharedInstances" />
  <PeerOutlines v-if="$cwa.admin.isEditing && !cloneMode.source.value" />
  <HoverOutline v-if="$cwa.admin.isEditing" />
  <DraftMarkers v-if="$cwa.admin.isEditing && !cloneMode.source.value" />
  <ClonePlacementMenu
    v-if="cloneTarget"
    :key="cloneTarget.key"
    :stack="cloneTarget.stack"
    :type="cloneTarget.type"
    :point="cloneTarget.point"
    :link="cloneTarget.link"
    @close="cloneTarget = undefined"
  />
  <LinkMenu
    v-if="linkTarget"
    :key="linkTarget.key"
    :stack="linkTarget.stack"
    :type="linkTarget.type"
    :point="linkTarget.point"
    :link="linkTarget.link"
    :page-settings="!!linkTarget.marked"
    :edit="linkTarget.edit"
    @page-settings="editLinkedPageField"
    @close="linkTarget = undefined"
  />
  <PageFieldSettings
    v-if="pageSettings"
    :target="pageSettings"
    @close="pageSettings = undefined"
  />
</template>
