<!-- The kit button: soft, solid or ghost, with icon, loading state, pressed state, disabled reason and a split options menu. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed, defineAsyncComponent, ref, useId, useTemplateRef, watch } from 'vue'
import type { Component } from 'vue'
import Spinner from './Spinner.vue'
import Menu from './Menu.vue'
import type { MenuEntry, MenuItem } from '../core/ui/menu-entries'
import { buttonLooks, openTriggerMark, pressedLook } from '../core/ui/kit-looks'
import type { ButtonTone, ButtonVariant } from '../core/ui/kit-looks'

const {
  label,
  shortLabel,
  variant = 'soft',
  tone = 'accent',
  size = 'md',
  icon,
  iconOnly = false,
  largeIcon = false,
  loading = false,
  disabled = false,
  disabledReason,
  type = 'button',
  options,
  optionsLabel = 'More actions',
  ariaLabel,
  stretch = false,
  truncate = false,
  pressed = undefined,
  onBlocked,
} = defineProps<{
  label?: string
  shortLabel?: string
  variant?: ButtonVariant
  tone?: ButtonTone
  size?: 'sm' | 'md'
  icon?: Component
  iconOnly?: boolean
  /** @internal */
  largeIcon?: boolean
  loading?: boolean
  disabled?: boolean
  disabledReason?: string
  type?: 'button' | 'submit' | 'reset'
  options?: MenuEntry[]
  optionsLabel?: string
  ariaLabel?: string
  stretch?: boolean
  truncate?: boolean
  pressed?: boolean
  onBlocked?: () => void
}>()

const ReasonPopover = defineAsyncComponent(() => import('../core/ui/ReasonPopover.vue'))

const emit = defineEmits<{ click: [event: MouseEvent], select: [item: MenuItem] }>()

const split = useTemplateRef<HTMLElement>('split')
const button = useTemplateRef<HTMLElement>('button')

const inactive = computed(() => loading || disabled)

const reason = computed(() => disabled ? disabledReason : undefined)

const reasonId = useId()

const reasonShown = ref(false)
watch(reason, now => now || (reasonShown.value = false))

const hasLead = computed(() => loading || !!icon)

const boxClasses = computed(() => {
  const small = size === 'sm'
  if (iconOnly) {
    return small ? 'cwa:h-8 cwa:w-8 cwa:pointer-coarse:h-hit cwa:pointer-coarse:w-hit cwa:px-0' : 'cwa:h-control cwa:w-control cwa:pointer-coarse:h-hit cwa:pointer-coarse:w-hit cwa:px-0'
  }
  const height = stretch ? 'cwa:h-full' : 'cwa:h-control cwa:pointer-coarse:h-hit'
  const padding = small ? 'cwa:px-3' : (hasLead.value ? 'cwa:pl-3 cwa:pr-4' : 'cwa:px-4')
  return `${height} ${padding}`
})

const moreVariant = computed<ButtonVariant>(() => label ? variant : 'soft')

const stretchedMore = 'cwa:relative cwa:h-full cwa:aspect-square cwa:pointer-coarse:min-w-hit cwa:after:absolute cwa:after:left-0 cwa:after:-top-cta-inset cwa:after:-right-cta-inset cwa:after:-bottom-[calc(var(--cwa-spacing-cta-inset)+1px)] cwa:after:content-[\'\']'

const moreClasses = computed(() => {
  const look = buttonLooks[moreVariant.value][tone]
  const box = stretch ? stretchedMore : 'cwa:size-control cwa:pointer-coarse:size-hit'
  return [box, look.rest, 'cwa:cursor-pointer']
})

const classes = computed(() => {
  const look = buttonLooks[variant][tone]
  return [
    boxClasses.value,
    truncate ? 'cwa:min-w-0 cwa:max-w-full' : 'cwa:shrink-0',
    size === 'sm' ? 'cwa:text-helper' : 'cwa:text-label',
    pressed ? pressedLook.rest : look.rest,
    inactive.value ? '' : pressed ? pressedLook.hover : [look.hover, look.open, iconOnly ? '' : openTriggerMark],
    disabled ? 'cwa:opacity-50 cwa:cursor-not-allowed' : loading ? 'cwa:cursor-progress' : 'cwa:cursor-pointer',
  ]
})

function onClick(event: MouseEvent) {
  if (inactive.value) {
    event.preventDefault()
    if (disabled && !loading && onBlocked) {
      onBlocked()
      return
    }
    reasonShown.value = !!reason.value
    return
  }
  emit('click', event)
}
</script>

<template>
  <div
    v-if="options"
    ref="split"
    class="cwa:inline-flex cwa:shrink-0 cwa:gap-px"
    :class="{ 'cwa:h-full': stretch }"
  >
    <Button
      v-if="label"
      :label="label"
      :short-label="shortLabel"
      :variant="variant"
      :tone="tone"
      :size="size"
      :icon="icon"
      :icon-only="iconOnly"
      :loading="loading"
      :disabled="disabled"
      :disabled-reason="disabledReason"
      :on-blocked="onBlocked"
      :type="type"
      :aria-label="ariaLabel"
      :stretch="stretch"
      @click="emit('click', $event)"
    />
    <Menu
      :items="options"
      :label="optionsLabel"
      :at="split"
      @select="emit('select', $event)"
    >
      <button
        type="button"
        data-testid="button-options"
        :aria-label="optionsLabel"
        :disabled="loading"
        class="cwa:inline-flex cwa:shrink-0 cwa:items-center cwa:justify-center cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:ease-out cwa:motion-reduce:transition-none cwa:disabled:cursor-progress cwa:disabled:opacity-50"
        :class="[focusRing, moreClasses, loading ? '' : [buttonLooks[moreVariant][tone].hover, buttonLooks[moreVariant][tone].open]]"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          fill="currentColor"
          :class="largeIcon ? 'cwa:size-[calc(var(--cwa-spacing-control)*5/9)]' : 'cwa:size-4'"
        ><circle
          cx="8"
          cy="3"
          r="1.6"
        /><circle
          cx="8"
          cy="8"
          r="1.6"
        /><circle
          cx="8"
          cy="13"
          r="1.6"
        /></svg>
      </button>
    </Menu>
  </div>
  <button
    v-else
    ref="button"
    :type="type"
    :aria-label="iconOnly ? label : ariaLabel"
    :aria-disabled="inactive ? 'true' : undefined"
    :aria-busy="loading ? 'true' : undefined"
    :aria-pressed="pressed"
    :aria-describedby="reason ? reasonId : undefined"
    :title="reason"
    class="cwa:inline-flex cwa:items-center cwa:justify-center cwa:gap-2 cwa:whitespace-nowrap cwa:font-semibold cwa:leading-5 cwa:transition-colors cwa:duration-(--cwa-duration-fast) cwa:ease-out cwa:motion-reduce:transition-none"
    :class="[focusRing, classes]"
    @click="onClick"
  >
    <Spinner
      v-if="loading"
      :size="size === 'sm' ? 'sm' : 'md'"
    />
    <component
      :is="icon"
      v-else-if="icon"
      aria-hidden="true"
      class="cwa:shrink-0"
      :class="largeIcon ? 'cwa:size-[calc(var(--cwa-spacing-control)*5/9)]' : 'cwa:size-4'"
    />
    <template v-if="!iconOnly && shortLabel">
      <span
        class="cwa:min-w-0 cwa:sm:hidden"
        data-testid="button-short-label"
      >{{ shortLabel }}</span>
      <span class="cwa:hidden cwa:min-w-0 cwa:sm:inline">{{ label }}</span>
    </template>
    <span
      v-else-if="!iconOnly"
      class="cwa:min-w-0"
      :class="{ 'cwa:truncate': truncate }"
    >{{ label }}</span>
    <span
      v-if="reason"
      :id="reasonId"
      aria-hidden="true"
      class="cwa:sr-only"
    >{{ reason }}</span>
    <ReasonPopover
      v-if="reasonShown && reason && button"
      :anchor="button"
      :label="`Why ${label ?? ariaLabel} is unavailable`"
      :text="reason"
      @close="reasonShown = false"
    />
  </button>
</template>
