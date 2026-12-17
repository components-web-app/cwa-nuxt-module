<!-- Draws an authenticator app's otpauth address as a QR code in SVG. -->
<script setup lang="ts">
import { computed } from 'vue'
import { encode } from 'uqr'

const { value } = defineProps<{ value: string }>()

const QUIET = 4

const code = computed(() => {
  const { data, size } = encode(value, { ecc: 'M', border: 0 })
  let path = ''
  data.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) {
      path += `M${x + QUIET} ${y + QUIET}h1v1h-1z`
    }
  }))
  return { path, size: size + QUIET * 2 }
})
</script>

<template>
  <svg
    role="img"
    aria-label="QR code for your authenticator app"
    :viewBox="`0 0 ${code.size} ${code.size}`"
    shape-rendering="crispEdges"
    data-testid="totp-qr"
    class="cwa:block cwa:size-44 cwa:bg-white"
  >
    <path
      :d="code.path"
      fill="#000"
    />
  </svg>
</template>
