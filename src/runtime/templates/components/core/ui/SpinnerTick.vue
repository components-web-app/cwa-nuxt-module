<!-- The admin header's loader that turns into a tick when saving finishes. -->
<script lang="ts" setup>
// Based on. Credit https://codepen.io/splitti/pen/jLZjgx
defineProps<{ isLoading: boolean, isPending?: boolean }>()
</script>

<template>
  <svg
    class="cwa-spinner-tick cwa:w-6 cwa:h-6"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 100 100"
    xml:space="preserve"
    aria-hidden="true"
    :data-state="isPending ? 'pending' : (isLoading ? 'progress' : 'ready')"
  >
    <circle
      cx="50"
      cy="50"
      r="44"
    />
    <polyline points="25,55 45,70 75,33" />
  </svg>
</template>

<style>
.cwa-spinner-tick[data-state] polyline {
  fill: transparent;
  stroke: var(--cwa-color-green);
  stroke-width: 12;
  opacity: 0;
  transition: opacity .6s;
}

.cwa-spinner-tick[data-state='ready'] polyline {
  opacity: 1;
}

.cwa-spinner-tick[data-state] circle {
  fill: transparent;
  stroke: var(--cwa-color-orange);
  stroke-width: 12;
  stroke-dasharray: 314;
  transform-origin: 50% 50% 0;
  transition: fill 1s, stroke-width 1s, stroke-dashoffset 1s;
}

.cwa-spinner-tick[data-state='progress'] circle {
  animation: cwa-spinner-tick-spin 1.8s linear infinite;
}

.cwa-spinner-tick[data-state='pending'] circle {
  fill: var(--cwa-color-orange);
  animation: cwa-spinner-tick-pulse 2.8s ease-in-out infinite;
}

.cwa-spinner-tick[data-state='ready'] circle {
  stroke: none;
  stroke-width: 0;
  stroke-dashoffset: 66;
  animation: none;
  transition: fill 1s;
}

@keyframes cwa-spinner-tick-pulse {
  0% {
    opacity: 1;
  }
  50% {
    opacity: 0.6;
  }
  100% {
    opacity: 1;
  }
}

@keyframes cwa-spinner-tick-spin {
  0% {
    transform: rotate(0deg);
    stroke-dashoffset: 66;
  }
  50% {
    transform: rotate(540deg);
    stroke-dashoffset: 314;
  }
  100% {
    transform: rotate(1080deg);
    stroke-dashoffset: 66;
  }
}
</style>
