<!-- The + button that adds a component to an empty group in edit mode. -->
<script setup lang="ts">
import { onMounted } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'

const props = withDefaults(defineProps<{
  screenReaderAction?: string
  iri?: string
  disabled?: boolean
}>(), {
  screenReaderAction: 'Hot Spot Button',
  iri: undefined,
  disabled: false,
})

const $cwa = useCwa()
onMounted(() => {
  if (props.iri) {
    $cwa.admin.eventBus.emit('componentMounted', props.iri + '_placeholder')
  }
})
</script>

<template>
  <button
    type="button"
    class="cwa:relative cwa:inline-flex cwa:items-center cwa:justify-center cwa:rounded-full cwa:size-6 cwa:m-0 cwa:text-white"
    :class="[disabled ? 'cwa:bg-stone-600 cwa:cursor-not-allowed' : 'cwa:bg-blue-600 cwa:hot-spot cwa:cursor-pointer']"
    :aria-disabled="disabled ? 'true' : undefined"
    :data-cwa-add-to-group="iri"
  >
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      class="cwa:relative cwa:z-10 cwa:size-4"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
    ><path d="M8 3v10M3 8h10" /></svg>
    <span class="cwa:sr-only">{{ screenReaderAction }}</span>
  </button>
</template>

<style>
@keyframes large-expand {
  0% {
    transform: scale(1.1);
  }
  37% {
    transform: scale(1.8);
  }
  40% {
    transform: scale(1.8);
  }
  100% {
    transform: scale(1.1);
  }
}
@keyframes small-expand {
  12% {
    transform: scale(1);
  }
  45% {
    transform: scale(1.4);
  }
  100% {
    transform: scale(1);
  }
}

.cwa\:hot-spot {
  &:before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: inherit;
    border-radius: 100%;
    opacity: .2;
    animation: large-expand 2s 3;
    z-index: 0;
  }
  &:after {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: inherit;
    border-radius: 100%;
    opacity: .45;
    animation: small-expand 2s 3;
    z-index: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cwa\:hot-spot:before {
    animation: none;
    transform: scale(1.8);
  }
  .cwa\:hot-spot:after {
    animation: none;
    transform: scale(1.4);
  }
}
</style>
