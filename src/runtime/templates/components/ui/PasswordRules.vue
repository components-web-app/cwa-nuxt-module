<!-- Lists the API's password rules under a password field and ticks each one the password meets. -->
<script setup lang="ts">
import { computed, onMounted, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import StateGlyph from '../core/ui/StateGlyph.vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { passwordPolicy } from '#cwa/api/auth/password-policy'
import type { PasswordPolicy } from '#cwa/api/auth/password-policy'

const { password } = defineProps<{
  password?: string | null
}>()

const $cwa = useCwa()
const loaded = shallowRef<Readonly<ShallowRef<PasswordPolicy | undefined>>>()

onMounted(() => {
  loaded.value = passwordPolicy($cwa)
})

const policy = computed(() => loaded.value?.value)
const length = computed(() => [...(password ?? '')].length)
const longEnough = computed(() => !!policy.value && length.value >= policy.value.minLength)
const tooLong = computed(() => !!policy.value && length.value > policy.value.maxLength)
</script>

<template>
  <ul
    v-if="policy"
    data-testid="password-rules"
    class="cwa:m-0 cwa:mt-2 cwa:flex cwa:list-none cwa:flex-col cwa:gap-1 cwa:p-0 cwa:text-helper"
  >
    <li
      data-rule="min-length"
      :data-met="longEnough"
      class="cwa:flex cwa:items-start cwa:gap-1.5"
      :class="longEnough ? 'cwa:text-fg-secondary' : 'cwa:text-fg-muted'"
    >
      <StateGlyph
        v-if="longEnough"
        kind="saved"
        class="cwa:mt-0.5"
      />
      <svg
        v-else
        viewBox="0 0 16 16"
        aria-hidden="true"
        class="cwa:mt-0.5 cwa:size-4 cwa:shrink-0"
      >
        <circle
          cx="8"
          cy="8"
          r="5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        />
      </svg>
      <span><span class="cwa:sr-only">{{ longEnough ? 'Done' : 'Not yet' }}: </span>At least {{ policy.minLength }} characters</span>
    </li>
    <li
      v-if="tooLong"
      data-rule="max-length"
      class="cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-danger-fg"
    >
      <StateGlyph
        kind="error"
        class="cwa:mt-0.5"
      />
      <span>Use {{ policy.maxLength }} characters or fewer.</span>
    </li>
    <li
      v-if="policy.notCompromised"
      data-rule="not-compromised"
      class="cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-fg-muted"
    >
      <StateGlyph
        kind="info"
        class="cwa:mt-0.5"
      />
      <span>It will be checked against passwords exposed in data breaches.</span>
    </li>
  </ul>
</template>
