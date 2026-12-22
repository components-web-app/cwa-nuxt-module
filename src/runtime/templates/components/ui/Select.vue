<!-- The kit select field, opening as a bottom sheet on a phone. -->
<script setup lang="ts">
import { computed, useId, useTemplateRef, watch } from 'vue'
import { consola } from 'consola'
import {
  ListboxContent,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxItemIndicator,
  ListboxRoot,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectPortal,
  SelectRoot,
  SelectSeparator,
  SelectTrigger,
  SelectViewport,
} from 'reka-ui'
import Field from '../core/ui/Field.vue'
import type { FieldWidth } from '../core/ui/Field.vue'
import { popperPlacement } from '../core/ui/popover-gap'
import ChevronGlyph from '../core/ui/ChevronGlyph.vue'
import OptionIcon from '../core/ui/OptionIcon.vue'
import CheckGlyph from '../core/ui/CheckGlyph.vue'
import { useFieldModel, useFieldProps } from '../core/ui/field-context'
import BottomSheet from '../core/ui/BottomSheet.vue'
import { useFieldPicker } from '../core/ui/field-picker'
import { fieldBox, fieldDisabled, fieldFill, groupHeading, menuPanel, optionLook, sheetGroupHeading, sheetOptionLook } from '../core/ui/field-looks'
import { focusRing } from '../core/ui/focus-ring'
import { buttonLooks } from '../core/ui/kit-looks'
import { menuGroups } from '../core/ui/menu-entries'
import type { MenuEntry, MenuItem } from '../core/ui/menu-entries'
import type { ResourceModelField } from '#cwa/resources/model-editors'

const NONE = '__cwa-none__'

type NullItem = Omit<MenuItem, 'value'> & { value: null }

const props = withDefaults(defineProps<{
  label: string
  labelHidden?: boolean
  info?: string
  description?: string
  optional?: boolean
  placeholder?: string
  width?: FieldWidth
  disabled?: boolean
  disabledReason?: string
  options: (MenuEntry | NullItem)[]
  nullable?: boolean
  noneLabel?: string
  highlightChosen?: boolean
  field?: string
  model?: ResourceModelField<string>
  modelValue?: string | null
}>(), {
  labelHidden: false,
  info: undefined,
  description: undefined,
  optional: false,
  placeholder: 'Choose…',
  width: 'md',
  disabled: false,
  disabledReason: undefined,
  nullable: false,
  noneLabel: undefined,
  highlightChosen: false,
  field: undefined,
  model: undefined,
  modelValue: undefined,
})

const emit = defineEmits<{ 'update:modelValue': [value: string | null | undefined] }>()

const { model, value, state, locked, held } = useFieldModel<string>(props, emit)
const id = useId()
const fieldProps = useFieldProps(props, { state, model, controlId: id, inactive: () => locked.value })

function isNone(item: { value?: unknown }) {
  return item.value === null || item.value === undefined
}

const allGroups = computed(() => menuGroups(props.options as MenuEntry[]))
const noneItem = computed(() => props.nullable ? allGroups.value.flatMap(group => group.items).find(isNone) : undefined)
const noneText = computed(() => props.noneLabel ?? noneItem.value?.label ?? 'None')
const groups = computed(() => props.nullable
  ? allGroups.value.map(group => ({ ...group, items: group.items.filter(item => !isNone(item)) })).filter(group => group.items.length)
  : allGroups.value)
const items = computed(() => groups.value.flatMap(group => group.items))
const chosen = computed<MenuItem | undefined>(() => items.value.find(item => item.value === value.value))
const shown = computed(() => {
  if (chosen.value) {
    return chosen.value.label
  }
  return props.nullable && (value.value === null || value.value === undefined) ? noneText.value : undefined
})

if (import.meta.env.DEV) {
  watch(() => props.options, (options) => {
    const values = menuGroups(options as MenuEntry[]).flatMap(group => group.items).map(item => item.value as unknown)
    values.some(option => option !== null && option !== undefined && typeof option !== 'string')
    && consola.warn(`CwaUiSelect "${props.label}": option values must be strings.`)
    !props.nullable && values.includes(null)
    && consola.warn(`CwaUiSelect "${props.label}": an option with a null value needs \`nullable\`, which shows it as the None option.`)
  }, { immediate: true })
}

const selected = computed(() => value.value === null || value.value === undefined ? (props.nullable ? NONE : undefined) : value.value)

function choose(next: unknown) {
  const picked = next === NONE ? null : next as string
  if (picked !== value.value) {
    value.value = picked
  }
}

const inactive = computed(() => props.disabled || locked.value)
const highlightedLook = buttonLooks.solid.accent
const highlighted = computed(() => props.highlightChosen && !!chosen.value && !inactive.value)

function labelOfValue(candidate: unknown) {
  return allGroups.value.flatMap(group => group.items).find(item => item.value === candidate)?.label ?? String(candidate)
}
const blocked = computed(() => props.disabled && !!props.disabledReason)
const trigger = useTemplateRef<{ $el: HTMLElement }>('trigger')
const listbox = useTemplateRef<{ highlightSelected: () => void }>('listbox')
const { open, sheetOpen, sheetId, returnTo, setOpen, anyOpen, sheetControls } = useFieldPicker({
  id,
  fallback: () => trigger.value?.$el,
  canOpen: () => !blocked.value && !held.value,
})

function enterList(event: Event) {
  event.preventDefault()
  listbox.value?.highlightSelected()
}

function chooseInSheet(next: unknown) {
  sheetOpen.value = false
  choose(next)
}
</script>

<template>
  <Field
    v-bind="fieldProps"
    :format="labelOfValue"
  >
    <template #default="{ describedBy, tone, busy }">
      <SelectRoot
        :open="open"
        :model-value="selected"
        :disabled="inactive && !blocked"
        @update:open="setOpen"
        @update:model-value="choose"
      >
        <SelectTrigger
          :id="id"
          ref="trigger"
          as-child
          :aria-describedby="describedBy"
          :aria-invalid="tone === 'danger' ? 'true' : undefined"
          :aria-busy="busy ? 'true' : undefined"
          :aria-disabled="blocked ? 'true' : undefined"
          data-testid="select-trigger"
          :aria-readonly="held ? 'true' : undefined"
          :class="[focusRing, fieldBox, highlighted && !tone ? [highlightedLook.rest, highlightedLook.hover] : fieldFill(tone, inactive), blocked ? 'cwa:cursor-not-allowed' : 'cwa:cursor-pointer', 'cwa:gap-2 cwa:px-3 cwa:text-left cwa:data-[state=open]:outline-2 cwa:data-[state=open]:outline-offset-2 cwa:data-[state=open]:outline-accent-fg cwa:disabled:cursor-not-allowed', { [fieldDisabled]: inactive }]"
        >
          <button
            type="button"
            :aria-expanded="anyOpen ? 'true' : 'false'"
            v-bind="sheetControls"
          >
            <OptionIcon
              v-if="chosen?.icon"
              :svg="chosen.icon"
            />
            <span
              class="cwa:min-w-0 cwa:flex-1 cwa:truncate"
              :class="{ 'cwa:text-muted-on-field': !shown && !inactive }"
            >{{ shown ?? placeholder }}</span>
            <span
              v-if="chosen?.dot"
              aria-hidden="true"
              data-testid="select-dot"
              class="cwa:size-3 cwa:shrink-0 cwa:rounded-full"
              :class="chosen.dot"
            />
            <ChevronGlyph />
          </button>
        </SelectTrigger>
        <SelectPortal>
          <SelectContent
            position="popper"
            side="bottom"
            align="start"
            v-bind="popperPlacement"
            :class="[menuPanel, 'cwa:min-w-(--reka-select-trigger-width)']"
            data-testid="select-menu"
          >
            <SelectViewport class="cwa:py-1">
              <SelectItem
                v-if="nullable"
                :value="NONE"
                :class="[optionLook, 'cwa:text-fg-muted cwa:data-highlighted:text-fg-secondary']"
              >
                <SelectItemText class="cwa:flex-1">
                  {{ noneText }}
                </SelectItemText>
                <SelectItemIndicator><CheckGlyph /></SelectItemIndicator>
              </SelectItem>
              <template
                v-for="(group, groupIndex) in groups"
                :key="groupIndex"
              >
                <SelectSeparator
                  v-if="groupIndex > 0 && !group.group"
                  class="cwa:my-1 cwa:h-px cwa:bg-line"
                />
                <SelectGroup>
                  <SelectLabel
                    v-if="group.group"
                    :class="groupHeading"
                  >
                    {{ group.group }}
                  </SelectLabel>
                  <SelectItem
                    v-for="item in group.items"
                    :key="item.value ?? item.label"
                    :value="item.value ?? item.label"
                    :disabled="item.disabled"
                    :class="optionLook"
                  >
                    <OptionIcon
                      v-if="item.icon"
                      :svg="item.icon"
                    />
                    <span class="cwa:flex cwa:min-w-0 cwa:flex-1 cwa:flex-col">
                      <SelectItemText :class="{ 'cwa:opacity-50': item.disabled }">{{ item.label }}</SelectItemText>
                      <span
                        v-if="item.disabled && item.disabledReason"
                        class="cwa:text-helper cwa:text-fg-muted cwa:group-data-highlighted:text-fg-secondary"
                      >{{ item.disabledReason }}</span>
                      <span
                        v-else-if="item.description"
                        class="cwa:text-helper cwa:text-fg-muted cwa:group-data-highlighted:text-fg-secondary"
                      >{{ item.description }}</span>
                    </span>
                    <span
                      v-if="item.dot"
                      aria-hidden="true"
                      data-testid="select-dot"
                      class="cwa:size-2 cwa:shrink-0 cwa:rounded-full"
                      :class="item.dot"
                    />
                    <SelectItemIndicator><CheckGlyph /></SelectItemIndicator>
                  </SelectItem>
                </SelectGroup>
              </template>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>
      <BottomSheet
        v-model:open="sheetOpen"
        :label="label"
        actions
        :panel-id="sheetId"
        :return-to="returnTo"
        test-id="select-sheet"
      >
        <ListboxRoot
          ref="listbox"
          :model-value="selected"
          @entry-focus="enterList"
        >
          <ListboxContent
            :aria-label="label"
            data-sheet-focus
            class="cwa:py-1 cwa:outline-none"
          >
            <ListboxItem
              v-if="nullable"
              :value="NONE"
              :class="[sheetOptionLook, 'cwa:text-fg-muted cwa:data-highlighted:text-fg-secondary']"
              @select.prevent="chooseInSheet(NONE)"
            >
              <span class="cwa:flex-1">{{ noneText }}</span>
              <ListboxItemIndicator><CheckGlyph /></ListboxItemIndicator>
            </ListboxItem>
            <template
              v-for="(group, groupIndex) in groups"
              :key="groupIndex"
            >
              <div
                v-if="groupIndex > 0 && !group.group"
                aria-hidden="true"
                class="cwa:my-1 cwa:h-px cwa:bg-line"
              />
              <ListboxGroup>
                <ListboxGroupLabel
                  v-if="group.group"
                  :class="sheetGroupHeading"
                >
                  {{ group.group }}
                </ListboxGroupLabel>
                <ListboxItem
                  v-for="item in group.items"
                  :key="item.value ?? item.label"
                  :value="item.value ?? item.label"
                  :disabled="item.disabled"
                  :aria-disabled="item.disabled ? 'true' : undefined"
                  :class="sheetOptionLook"
                  @select.prevent="chooseInSheet(item.value ?? item.label)"
                >
                  <OptionIcon
                    v-if="item.icon"
                    :svg="item.icon"
                  />
                  <span class="cwa:flex cwa:min-w-0 cwa:flex-1 cwa:flex-col">
                    <span :class="{ 'cwa:opacity-50': item.disabled }">{{ item.label }}</span>
                    <span
                      v-if="item.disabled && item.disabledReason"
                      class="cwa:text-helper cwa:text-fg-muted cwa:group-data-highlighted:text-fg-secondary"
                    >{{ item.disabledReason }}</span>
                    <span
                      v-else-if="item.description"
                      class="cwa:text-helper cwa:text-fg-muted cwa:group-data-highlighted:text-fg-secondary"
                    >{{ item.description }}</span>
                  </span>
                  <span
                    v-if="item.dot"
                    aria-hidden="true"
                    data-testid="select-dot"
                    class="cwa:size-2 cwa:shrink-0 cwa:rounded-full"
                    :class="item.dot"
                  />
                  <ListboxItemIndicator><CheckGlyph /></ListboxItemIndicator>
                </ListboxItem>
              </ListboxGroup>
            </template>
          </ListboxContent>
        </ListboxRoot>
      </BottomSheet>
    </template>
  </Field>
</template>
