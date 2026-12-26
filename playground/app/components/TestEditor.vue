<template>
  <CwaUiFieldPresence
    :model="model"
    v-bind="enabled ? listeners : {}"
  >
    <div
      v-bind="$attrs"
      ref="element"
      :contenteditable="enabled ? 'true' : 'false'"
      :aria-readonly="enabled && held ? 'true' : undefined"
      :data-transport="bySaver ? 'saver' : 'model'"
      data-testid="test-editor"
      data-cwa-edit-on-click
      @beforeinput="refuseWhileHeld"
      @input="typed"
      @click="focusOnClick"
    />
  </CwaUiFieldPresence>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import { useCwaFieldSaver } from '#cwa/composables/cwa-field-saver'
import { useCwaEvents } from '#cwa/composables/cwa-events'
import type { CwaAction } from '#cwa/events/event-map'
import { useCwaInlineEditor } from '#cwa/composables/cwa-inline-editor'
import type { CwaResource } from '#cwa/resources/resource-utils'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  iri: string
  field: string
  label?: string
  transport?: 'model' | 'saver'
  saveDelay?: number
}>(), {
  label: 'Content',
  transport: 'model',
  saveDelay: 250,
})

const $cwa = useCwa()
const stack = $cwa.admin.resourceStackManager
const iri = toRef(props, 'iri')
const element = ref<HTMLElement | null>(null)
const model = useCwaResourceModel<string>(iri, props.field)
const bySaver = computed(() => props.transport === 'saver' && !$cwa.resources.isNewResource(props.iri))
const stored = computed(() => $cwa.resources.getResource(props.iri).value?.data?.[props.field] as string | undefined)

function componentOf(of: string | undefined) {
  return of ? $cwa.resources.findPublishedComponentIri(of).value ?? of : of
}

const selected = computed(() => {
  const current = stack.currentIri.value
  return current === props.iri || (stack.forcePublishedVersion.value !== true && !!current && componentOf(current) === componentOf(props.iri))
})

let unsent: string | undefined
let sent: string | undefined
let timer: ReturnType<typeof setTimeout> | undefined

async function save(): Promise<CwaResource | false> {
  clearTimeout(timer)
  timer = undefined
  const text = unsent
  if (text === undefined) {
    return $cwa.resources.getResource(props.iri).value?.data ?? false
  }
  saver.saving()
  try {
    const resource = await $cwa.cwaFetch.fetch<CwaResource>(props.iri, {
      method: 'PATCH',
      headers: { 'content-type': 'application/merge-patch+json' },
      body: { [props.field]: text },
    })
    sent = text
    unsent === text && (unsent = undefined)
    saver.saved(resource)
    return resource
  }
  catch {
    saver.failed('The text could not be saved.', save)
    return false
  }
}

const saver = useCwaFieldSaver(() => bySaver.value ? props.iri : undefined, props.field, { flush: save, label: props.label })

const acting = ref<'publishing' | 'deleting'>()
const { wrap } = useCwaEvents()
for (const [name, reason] of [['publish', 'publishing'], ['delete', 'deleting']] as const) {
  wrap(name, async (action: CwaAction, next) => {
    if (!bySaver.value || ![props.iri, $cwa.resources.findPublishedComponentIri(props.iri).value].includes(action.iri)) {
      return next()
    }
    acting.value = reason
    try {
      return await next()
    }
    finally {
      acting.value = undefined
    }
  })
}

const busy = computed(() => bySaver.value ? acting.value ?? false : model.busy.value)
const held = computed(() => !!busy.value || !!(bySaver.value ? saver.remoteChange.value : model.remoteChange.value))
const enabled = computed(() => $cwa.admin.isEditing && !model.readOnly.value && selected.value)
const listeners = computed(() => model.focusListeners ?? {})

function shown() {
  return bySaver.value ? (unsent ?? stored.value) : model.model.value
}

function write(html: string | null | undefined) {
  const el = element.value
  if (el && el.innerHTML !== (html ?? '')) {
    el.innerHTML = html ?? ''
  }
}

function focusOnClick() {
  const el = element.value
  enabled.value && el && document.activeElement !== el && el.focus({ preventScroll: true })
}

function refuseWhileHeld(event: InputEvent) {
  held.value && event.preventDefault()
}

function typed() {
  const html = element.value?.innerHTML ?? ''
  if (!bySaver.value) {
    model.model.value = html
    return
  }
  unsent = html
  saver.pending()
  clearTimeout(timer)
  timer = setTimeout(save, props.saveDelay)
}

watch(() => [props.iri, !bySaver.value ? model.model.value : stored.value] as const, ([at, value], [was]) => {
  if (!bySaver.value || unsent === undefined) {
    write(value)
    return
  }
  if (at !== was || value === undefined || value === sent || value === unsent) {
    return
  }
  const userId = $cwa.resources.getResource(props.iri).value?.data?._metadata?.lastWrite?.userId as string | undefined
  saver.conflict({
    user: userId ? { id: userId, isSelf: userId === $cwa.auth.user?.['@id'] } : undefined,
    value,
    keepMine: async () => {
      unsent = element.value?.innerHTML ?? unsent
      if (await save() === false) {
        throw new Error('Your version could not be saved.')
      }
    },
    loadNew: () => {
      clearTimeout(timer)
      unsent = undefined
      write(stored.value)
    },
  })
})

useCwaInlineEditor(model, element, { label: props.label, enabled: () => enabled.value })

onMounted(() => write(shown()))

onBeforeUnmount(() => clearTimeout(timer))
</script>
