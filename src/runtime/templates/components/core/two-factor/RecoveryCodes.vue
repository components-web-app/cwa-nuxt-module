<script setup lang="ts">
import { computed } from 'vue'
import CwaUiButton from '../../ui/Button.vue'
import CopyGlyph from '../ui/CopyGlyph.vue'
import { createAnnouncer } from '../ui/field-context'
import { recoveryCodesFile } from '#cwa/api/two-factor'

const { codes, site } = defineProps<{
  codes: string[]
  site: string
}>()

const { message, announce } = createAnnouncer()

const file = computed(() => recoveryCodesFile(codes, site))

async function copy() {
  try {
    await navigator.clipboard.writeText(codes.join('\n'))
    announce('Recovery codes copied')
  }
  catch {
    announce('The recovery codes couldn\'t be copied. Select them and copy them yourself.')
  }
}

function download() {
  const url = URL.createObjectURL(new Blob([file.value], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `recovery-codes-${site.replace(/[^\w.-]+/g, '-')}.txt`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url))
  announce('Recovery codes downloaded')
}
</script>

<template>
  <div
    class="cwa:flex cwa:flex-col cwa:gap-y-stack"
    data-testid="recovery-codes"
  >
    <p class="cwa:m-0 cwa:text-fg-secondary">
      Each code signs you in once if you can't use your authenticator app or passkey. Save them somewhere safe now: they won't be shown again.
    </p>
    <ol
      aria-label="Recovery codes"
      class="cwa:m-0 cwa:grid cwa:list-none cwa:grid-cols-2 cwa:gap-x-6 cwa:gap-y-1 cwa:bg-field cwa:p-4 cwa:font-mono cwa:text-control cwa:text-fg"
    >
      <li
        v-for="code in codes"
        :key="code"
        data-testid="recovery-code"
      >
        {{ code }}
      </li>
    </ol>
    <div class="cwa:flex cwa:flex-wrap cwa:gap-actions">
      <CwaUiButton
        label="Copy codes"
        :icon="CopyGlyph"
        data-testid="recovery-codes-copy"
        @click="copy"
      />
      <CwaUiButton
        label="Download .txt"
        data-testid="recovery-codes-download"
        @click="download"
      />
    </div>
    <p
      role="status"
      aria-live="polite"
      class="cwa:sr-only"
      data-testid="recovery-codes-announcer"
    >
      {{ message }}
    </p>
  </div>
</template>
