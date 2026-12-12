<script setup lang="ts">
import { POPOVER_GAP } from '../core/ui/popover-gap'
import { popoverOpen } from '../core/ui/open-motion'
import { computed, provide, ref, useId, useTemplateRef, watch } from 'vue'
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'
import CwaUiButton from './Button.vue'
import CwaUiCombobox from './Combobox.vue'
import type { ComboboxSection } from './Combobox.vue'
import CwaUiSegmented from './Segmented.vue'
import { formSurfaceKey } from '../core/ui/field-keys'

type Direction = 'auto' | 'ltr' | 'rtl'

const COMMON = ['en', 'en-GB', 'en-US', 'fr', 'fr-CA', 'de', 'es', 'es-MX', 'it', 'pt', 'pt-BR', 'nl', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'el', 'tr', 'ru', 'uk', 'ar', 'he', 'fa', 'ur', 'hi', 'bn', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'cy', 'ga']
const RTL = ['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']
const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/

const { at, lang = null, dir = null } = defineProps<{
  at: HTMLElement | { x: number, y: number }
  lang?: string | null
  dir?: string | null
}>()

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  apply: [language: { lang: string, dir?: 'ltr' | 'rtl' }]
  remove: []
}>()

provide(formSurfaceKey, { unsaved: () => false, register: () => () => {} })

const id = useId()
const query = ref('')
const chosen = ref<string | null>(null)
const direction = ref<Direction>('auto')
const content = useTemplateRef<{ $el: HTMLElement }>('content')

const names = (() => {
  try {
    return new Intl.DisplayNames([typeof navigator === 'undefined' ? 'en' : navigator.language || 'en'], { type: 'language', languageDisplay: 'standard', fallback: 'code' })
  }
  catch {
    return undefined
  }
})()

function nameOf(tag: string) {
  try {
    return names?.of(tag) ?? tag
  }
  catch {
    return tag
  }
}

function labelOf(tag: string) {
  const name = nameOf(tag)
  return name === tag ? tag : `${name} · ${tag}`
}

function canonical(tag: string) {
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? tag
  }
  catch {
    return tag
  }
}

function textDirection(tag: string) {
  try {
    const locale = new Intl.Locale(tag) as Intl.Locale & { getTextInfo?: () => { direction?: string }, textInfo?: { direction?: string } }
    return (locale.getTextInfo?.() ?? locale.textInfo)?.direction
  }
  catch {
    return undefined
  }
}

function directionOf(tag: string): Direction {
  const known = textDirection(tag)
  if (known) {
    return known === 'rtl' ? 'rtl' : 'auto'
  }
  return RTL.includes(tag.split('-')[0]!.toLowerCase()) ? 'rtl' : 'auto'
}

const term = computed(() => query.value.trim())
const typedInvalid = computed(() => !!term.value && !LANGUAGE_TAG.test(term.value))

const sections = computed<ComboboxSection[]>(() => {
  const needle = term.value.toLowerCase()
  const common = COMMON
    .map(tag => ({ value: tag, label: labelOf(tag) }))
    .filter(option => !needle || option.label.toLowerCase().includes(needle))
  const typed = term.value && !typedInvalid.value ? canonical(term.value) : undefined
  const offerTyped = typed && !common.some(option => option.value.toLowerCase() === typed.toLowerCase())
  return [
    { key: 'common', label: 'Common languages', options: common },
    ...(offerTyped ? [{ key: 'typed', label: 'Language tag', options: [{ value: typed, label: labelOf(typed) }] }] : []),
  ].filter(section => section.options.length)
})

const directions = [
  { value: 'auto', label: 'Auto' },
  { value: 'ltr', label: 'Left to right' },
  { value: 'rtl', label: 'Right to left' },
]

const canApply = computed(() => !!chosen.value && !typedInvalid.value)

const reference = computed(() => {
  if (at instanceof HTMLElement) {
    return at
  }
  const { x, y } = at
  return { getBoundingClientRect: () => ({ x, y, left: x, top: y, right: x, bottom: y, width: 0, height: 0 }) }
})

watch(open, (isOpen) => {
  if (!isOpen) {
    return
  }
  query.value = ''
  chosen.value = lang && LANGUAGE_TAG.test(lang) ? lang : null
  const given = dir?.toLowerCase()
  direction.value = given === 'ltr' || given === 'rtl' ? given : 'auto'
}, { immediate: true })

function onOpenAutoFocus(event: Event) {
  event.preventDefault()
  content.value?.$el?.querySelector?.<HTMLInputElement>('[data-testid="combobox-input"]')?.focus()
}

function choose(tag: string) {
  chosen.value = tag
  direction.value = directionOf(tag)
}

function chooseDirection(next: string | null | undefined) {
  direction.value = next === 'ltr' || next === 'rtl' ? next : 'auto'
}

function apply() {
  if (!canApply.value || !chosen.value) {
    return
  }
  emit('apply', direction.value === 'auto' ? { lang: chosen.value } : { lang: chosen.value, dir: direction.value })
  open.value = false
}

function remove() {
  emit('remove')
  open.value = false
}

function keepForAnchor(event: CustomEvent<{ originalEvent: Event }>) {
  const target = event.detail.originalEvent.target
  at instanceof HTMLElement && target instanceof Node && at.contains(target) && event.preventDefault()
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor :reference="reference" />
    <PopoverPortal>
      <PopoverContent
        ref="content"
        side="bottom"
        align="start"
        :side-offset="POPOVER_GAP"
        :collision-padding="8"
        role="dialog"
        aria-label="Language"
        data-testid="language-popover"
        :class="['cwa:admin-font cwa:z-context cwa:flex cwa:max-h-[min(32rem,calc(100vh-1rem))] cwa:w-[min(22rem,calc(100vw-1rem))] cwa:flex-col cwa:bg-surface cwa:text-fg cwa:shadow-popover cwa:outline-1 cwa:outline-transparent', popoverOpen]"
        @open-auto-focus="onOpenAutoFocus"
        @focus-outside.prevent
        @pointer-down-outside="keepForAnchor"
      >
        <div class="cwa:min-h-0 cwa:flex-1 cwa:overflow-y-auto">
          <CwaUiCombobox
            v-model:query="query"
            label="Search languages"
            :sections="sections"
            :noun="['language', 'languages']"
            none-text="No languages match"
            @choose="choose"
          >
            <template #before>
              <p
                v-if="typedInvalid"
                :id="`${id}-invalid`"
                role="alert"
                data-testid="language-invalid"
                class="cwa:mx-6 cwa:my-0 cwa:text-helper cwa:text-danger-fg cwa:max-sm:mx-4"
              >
                {{ term }} isn’t a language tag. Use letters, then optional parts of letters or digits after hyphens, like fr-CA.
              </p>
            </template>
            <template #empty>
              <p
                v-if="!typedInvalid"
                class="cwa:mx-3 cwa:my-2 cwa:text-helper cwa:text-fg-muted"
              >
                No languages match
              </p>
            </template>
          </CwaUiCombobox>
        </div>
        <div class="cwa:flex cwa:flex-col cwa:gap-3 cwa:border-0 cwa:border-t cwa:border-solid cwa:border-line cwa:px-6 cwa:py-3 cwa:max-sm:px-4">
          <p
            data-testid="language-chosen"
            class="cwa:m-0 cwa:text-label"
          >
            <span class="cwa:text-fg-muted">Language: </span>{{ chosen ? labelOf(chosen) : 'none chosen' }}
          </p>
          <CwaUiSegmented
            :model-value="direction"
            label="Direction"
            :options="directions"
            @update:model-value="chooseDirection"
          />
          <div class="cwa:flex cwa:flex-wrap cwa:items-center cwa:justify-end cwa:gap-2">
            <CwaUiButton
              v-if="lang"
              label="Remove language"
              tone="danger"
              variant="ghost"
              class="cwa:mr-auto"
              @click="remove"
            />
            <CwaUiButton
              label="Cancel"
              variant="ghost"
              @click="open = false"
            />
            <CwaUiButton
              label="Apply"
              variant="solid"
              :disabled="!canApply"
              @click="apply"
            />
          </div>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
