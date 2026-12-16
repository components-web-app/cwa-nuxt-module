<!-- Shows two-factor recovery codes once, with Copy and Download. -->
<script setup lang="ts">
import LiveRegion from '#cwa/templates/components/core/ui/LiveRegion.vue'
import { computed } from 'vue'
import CwaUiButton from '../../ui/Button.vue'
import CopyGlyph from '../ui/CopyGlyph.vue'
import { createAnnouncer } from '../ui/field-context'
import { recoveryCodesFile } from '#cwa/api/auth/two-factor'
import { saveFile } from '#cwa/utils/save-file'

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
  saveFile({ name: `recovery-codes-${site.replace(/[^\w.-]+/g, '-')}.txt`, text: file.value, type: 'text/plain;charset=utf-8' })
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
    <LiveRegion
      data-testid="recovery-codes-announcer"
      :message="message"
    />
  </div>
</template>
