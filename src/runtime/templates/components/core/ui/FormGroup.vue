<!-- The Save form for an admin page: section navigation, unsaved count, the always visible Cancel and Save, and the leave guard. -->
<script setup lang="ts">
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, nextTick, onBeforeUnmount, provide, reactive, ref, useId, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import type { RouteLocationNormalized } from 'vue-router'
import CwaUiButton from '../../ui/Button.vue'
import CwaUiAlert from '../../ui/Alert.vue'
import CheckGlyph from './CheckGlyph.vue'
import DialogPanel from './DialogPanel.vue'
import TabStrip from './TabStrip.vue'
import { announceKey, fieldGroupKey, formSurfaceKey, sectionHeadingKey } from './field-keys'
import { changesText, dialogTabBadge, listText } from './dialog-form'
import type { DialogForm, DialogTab } from './dialog-form'
import { holdScrollPadding } from '#cwa/admin/editing/scroll-padding'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'

const SAVED_FOR = 1500

const props = defineProps<{
  form: DialogForm
  tabs?: DialogTab[]
  tab?: string
}>()

const emit = defineEmits<{
  'save': []
  'update:tab': [key: string]
}>()

defineSlots<{
  [key: string]: (() => any) | undefined
}>()

const confirm = useCwaConfirm()
const bar = useTemplateRef<HTMLElement>('bar')
const root = useTemplateRef<HTMLElement>('root')
const alert = useTemplateRef<InstanceType<typeof CwaUiAlert>>('alert')

const tabsId = useId()
const localTab = ref(props.tab ?? props.tabs?.[0]?.key)
const currentTab = computed({
  get: () => props.tab ?? localTab.value,
  set: (key) => {
    localTab.value = key
    key && emit('update:tab', key)
  },
})

const registry = reactive(new Map<string, { label: string, tab?: string }>())

function register(field: string, label: string, tab?: string) {
  registry.set(field, { label, tab })
  return () => {
    registry.get(field)?.label === label && registry.delete(field)
  }
}

function isUnsaved(field: string) {
  return props.form.unsavedFields.includes(field)
}

function noClaim() {
  return () => undefined
}

function fieldsOf(tab: string) {
  return [...registry.entries()].filter(([, entry]) => entry.tab === tab).map(([field]) => field)
}

const badges = computed(() => Object.fromEntries((props.tabs ?? []).map(tab => [tab.key, dialogTabBadge(fieldsOf(tab.key), props.form)])))

function tabLabelOf(field: string) {
  const tab = registry.get(field)?.tab
  return props.tabs?.find(candidate => candidate.key === tab)?.label
}

provide(announceKey, text => announce(text))
provide(formSurfaceKey, { unsaved: isUnsaved, register: (field, label) => register(field, label) })
provide(fieldGroupKey, { model: field => props.form.model(field), undo: () => undefined })
provide(sectionHeadingKey, 'h2')

function labelOf(field: string) {
  return registry.get(field)?.label ?? field
}

const unsavedCount = computed(() => props.form.unsavedFields.length)
const outsideForm = computed(() => !!props.tabs?.find(candidate => candidate.key === currentTab.value)?.outsideForm)
const errorFields = computed(() => Object.keys(props.form.fieldErrors))
const conflictFields = computed(() => Object.keys(props.form.conflicts))

const now = ref(Date.now())
let savedTimer: ReturnType<typeof setTimeout> | undefined
watch(() => props.form.savedAt, (savedAt) => {
  clearTimeout(savedTimer)
  now.value = Date.now()
  if (savedAt && savedAt + SAVED_FOR > now.value) {
    savedTimer = setTimeout(() => {
      now.value = Date.now()
    }, savedAt + SAVED_FOR - now.value)
  }
}, { immediate: true })
const justSaved = computed(() => !!props.form.savedAt && props.form.savedAt + SAVED_FOR > now.value && !unsavedCount.value)

const blockedText = computed(() => {
  if (conflictFields.value.length) {
    const n = conflictFields.value.length
    return `Choose ${n} ${n === 1 ? 'version' : 'versions'} to save`
  }
  return errorFields.value.length ? `${errorFields.value.length} to fix` : undefined
})

const saveLabel = computed(() => {
  if (props.form.saving) {
    return 'Saving…'
  }
  if (justSaved.value) {
    return 'Saved'
  }
  return unsavedCount.value ? `Save ${changesText(unsavedCount.value)}` : 'Save'
})

const saveName = computed(() => unsavedCount.value && !props.form.saving ? `Save ${unsavedText(unsavedCount.value)}` : undefined)
const saveDisabled = computed(() => !unsavedCount.value || !!conflictFields.value.length)
const saveReason = computed(() => conflictFields.value.length ? blockedText.value : unsavedCount.value ? undefined : 'Nothing has changed.')

const showAlert = ref(false)
const announcement = ref('')

function announce(text: string) {
  announcement.value = ''
  nextTick(() => {
    announcement.value = text
  })
}

const alertTitle = computed(() => {
  if (conflictFields.value.length) {
    const n = conflictFields.value.length
    const names = [...new Set(conflictFields.value.map(field => props.form.conflicts[field]?.name))].filter(Boolean) as string[]
    return `${n} ${n === 1 ? 'field' : 'fields'} changed by ${listText(names)} while you were editing.`
  }
  if (errorFields.value.length) {
    const n = errorFields.value.length
    return `Your changes weren't saved. ${n} ${n === 1 ? 'field needs' : 'fields need'} a change.`
  }
  return 'Your changes weren\'t saved.'
})

const alertFields = computed(() => conflictFields.value.length ? conflictFields.value : errorFields.value)
const hasIssue = computed(() => !!(conflictFields.value.length || errorFields.value.length || props.form.formError))

watch(hasIssue, (issue) => {
  if (!issue) {
    showAlert.value = false
  }
})

watch(() => props.form.failures, async (failures, previous) => {
  if (!failures || failures === previous) {
    return
  }
  showAlert.value = true
  const failed = alertFields.value
  if (failed.length && !failed.some(field => registry.get(field)?.tab === currentTab.value)) {
    const first = props.tabs?.find(tab => failed.some(field => registry.get(field)?.tab === tab.key))
    first && (currentTab.value = first.key)
  }
  announce(alertTitle.value)
  await nextTick()
  alert.value?.focus()
})

async function showField(field: string) {
  const tab = registry.get(field)?.tab
  tab && (currentTab.value = tab)
  await nextTick()
  root.value?.querySelector<HTMLElement>(`[data-cwa-field="${CSS.escape(field)}"] :is(input, textarea, button, [tabindex]:not([tabindex="-1"]))`)?.focus()
}

let asking: Promise<boolean> | undefined

function ask(title: string, description: string, go: string) {
  asking ??= confirm({ title, description, keep: 'Keep editing', go }).finally(() => {
    asking = undefined
  })
  return asking
}

function unsavedNames() {
  return props.form.unsavedFields.map(labelOf)
}

function unsavedText(count: number) {
  return `${count} unsaved ${count === 1 ? 'change' : 'changes'}`
}

async function cancel() {
  const names = unsavedNames()
  if (!names.length) {
    return
  }
  if (await ask(`Discard ${unsavedText(names.length)}?`, `Your changes to ${listText(names)} will be lost.`, 'Discard')) {
    props.form.discard()
  }
}

const router = useRouter()
let approvedLeave: string | undefined

function leaveKey(to: RouteLocationNormalized) {
  const { cwa_force: _force, ...query } = to.query
  return router.resolve({ path: to.path, query, hash: to.hash }).fullPath
}

onBeforeRouteLeave(async (to) => {
  const names = unsavedNames()
  const key = leaveKey(to)
  if (!names.length || approvedLeave === key) {
    return true
  }
  if (!await ask('Leave without saving?', `${unsavedText(names.length)} (${listText(names)}) will be lost.`, 'Leave')) {
    return false
  }
  approvedLeave = key
  return true
})

const stopAfterEach = router.afterEach((_to, _from, failure) => {
  if (failure) {
    approvedLeave = undefined
  }
})

const scrollPadding = holdScrollPadding('bottom')

watch(bar, (element) => {
  if (!element) {
    scrollPadding.release()
    return
  }
  scrollPadding.set(element.offsetHeight + (parseFloat(getComputedStyle(element).bottom) || 0))
}, { flush: 'post' })

function onBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}

watch(() => unsavedCount.value > 0, (dirty) => {
  if (typeof window === 'undefined') {
    return
  }
  if (dirty) {
    window.addEventListener('beforeunload', onBeforeUnload)
    return
  }
  window.removeEventListener('beforeunload', onBeforeUnload)
}, { immediate: true })

onBeforeUnmount(() => {
  stopAfterEach()
  scrollPadding.release()
  clearTimeout(savedTimer)
  typeof window !== 'undefined' && window.removeEventListener('beforeunload', onBeforeUnload)
})

defineExpose({ showField, announce })
</script>

<template>
  <div
    ref="root"
    data-testid="form-group"
    class="cwa:w-full cwa:text-fg cwa:[--cwa-spacing-control:var(--cwa-spacing-control-lg)] cwa:[--cwa-text-control:var(--cwa-text-control-lg)]"
    :class="{ 'cwa:md:grid cwa:md:grid-cols-[11.25rem_minmax(0,1fr)] cwa:md:gap-9': tabs?.length }"
  >
    <TabStrip
      v-if="tabs?.length"
      :id="tabsId"
      v-model="currentTab"
      :tabs="tabs"
      :badges="badges"
      class="cwa:max-md:mb-section"
    />
    <div
      class="cwa:min-w-0"
      :class="{ 'cwa:max-w-[48rem]': !outsideForm }"
    >
      <CwaUiAlert
        v-if="showAlert && hasIssue"
        ref="alert"
        :tone="conflictFields.length ? 'warning' : 'danger'"
        :title="alertTitle"
        class="cwa:mb-section"
        data-testid="form-group-alert"
      >
        <p
          v-if="conflictFields.length"
          class="cwa:m-0"
        >
          Nothing was saved. Choose which version to keep before saving.
        </p>
        <p
          v-else-if="form.formError"
          class="cwa:m-0"
        >
          {{ form.formError }}
        </p>
        <ul
          v-if="alertFields.length"
          class="cwa:mt-1 cwa:mb-0 cwa:list-none cwa:p-0"
        >
          <li
            v-for="field in alertFields"
            :key="field"
          >
            <button
              type="button"
              data-testid="form-group-alert-field"
              :class="[focusRingInset, 'cwa:cursor-pointer cwa:font-semibold cwa:text-fg cwa:underline cwa:underline-offset-2']"
              @click="showField(field)"
            >
              {{ labelOf(field) }}
            </button>
            <span
              v-if="tabLabelOf(field)"
              class="cwa:text-fg-muted"
            > · {{ tabLabelOf(field) }} tab</span>
          </li>
        </ul>
      </CwaUiAlert>
      <template v-if="tabs?.length">
        <div
          v-for="item in tabs"
          v-show="currentTab === item.key"
          :id="`${tabsId}-${item.key}-panel`"
          :key="item.key"
          role="tabpanel"
          :aria-labelledby="`${tabsId}-${item.key}`"
          :data-tab="item.key"
          data-testid="form-group-panel"
        >
          <DialogPanel
            :tab="item.key"
            :unsaved="isUnsaved"
            :register="register"
            :claim="noClaim"
          >
            <slot :name="item.key" />
          </DialogPanel>
        </div>
      </template>
      <slot v-else />
      <div
        v-if="!outsideForm"
        ref="bar"
        data-testid="form-group-actions"
        data-cwa-sticky
        class="cwa:sticky cwa:bottom-0 cwa:z-1 cwa:mt-section cwa:flex cwa:items-center cwa:justify-end cwa:gap-actions cwa:border-t cwa:border-line cwa:bg-surface-raised cwa:py-3 cwa:max-sm:bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))]"
      >
        <p
          v-if="blockedText"
          data-testid="form-group-blocked"
          class="cwa:m-0 cwa:me-auto cwa:text-helper cwa:text-fg-muted cwa:max-sm:hidden"
        >
          {{ blockedText }}
        </p>
        <div class="cwa:grid cwa:grid-cols-2 cwa:gap-actions cwa:max-sm:w-full cwa:sm:flex">
          <CwaUiButton
            label="Cancel"
            :disabled="!unsavedCount"
            disabled-reason="Nothing has changed."
            data-testid="form-group-cancel"
            @click="cancel"
          />
          <CwaUiButton
            variant="solid"
            :label="saveLabel"
            :aria-label="saveName"
            :loading="form.saving"
            :disabled="saveDisabled"
            :disabled-reason="saveReason"
            :icon="justSaved && !form.saving ? CheckGlyph : undefined"
            data-testid="form-group-save"
            @click="emit('save')"
          />
        </div>
      </div>
    </div>
    <span
      role="status"
      aria-live="polite"
      class="cwa:sr-only"
      data-testid="form-group-announcer"
    >{{ announcement }}</span>
  </div>
</template>
