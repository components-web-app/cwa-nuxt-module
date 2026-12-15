<!-- Lets you choose passkey or authenticator app when setting up two-factor sign-in. -->
<script setup lang="ts">
import { computed, useId } from 'vue'
import { RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import CwaUiBadge from '../../ui/Badge.vue'
import type { TwoFactorEnrolMethod } from '#cwa/api/auth/two-factor'

const { methods, label } = defineProps<{
  methods: TwoFactorEnrolMethod[]
  label: string
}>()

const method = defineModel<TwoFactorEnrolMethod>({ required: true })

const id = useId()

const cards: { value: TwoFactorEnrolMethod, title: string, line: string, recommended: boolean }[] = [
  { value: 'passkey', title: 'Passkey', line: 'Use your fingerprint, face or screen lock. Nothing to type.', recommended: true },
  { value: 'totp', title: 'Authenticator app', line: 'Enter a 6-digit code from an app such as Google Authenticator, 1Password or Bitwarden.', recommended: false },
]

const shown = computed(() => cards.filter(card => methods.includes(card.value)))

function choose(value: unknown) {
  const chosen = methods.find(candidate => candidate === value)
  if (chosen) {
    method.value = chosen
  }
}
</script>

<template>
  <div data-testid="two-factor-method">
    <RadioGroupRoot
      :model-value="method"
      :aria-label="label"
      class="cwa:flex cwa:flex-col cwa:gap-2"
      @update:model-value="choose"
    >
      <RadioGroupItem
        v-for="card in shown"
        :key="card.value"
        :value="card.value"
        :aria-labelledby="`${id}-${card.value}-title`"
        :aria-describedby="card.recommended ? `${id}-${card.value}-badge ${id}-${card.value}-line` : `${id}-${card.value}-line`"
        class="cwa:group/card cwa:flex cwa:w-full cwa:cursor-pointer cwa:items-start cwa:gap-3 cwa:border cwa:border-transparent cwa:bg-surface-raised cwa:p-4 cwa:text-start cwa:text-fg cwa:outline-1 cwa:outline-transparent cwa:hover:bg-button cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg cwa:data-[state=checked]:border-accent-fg cwa:data-[state=checked]:bg-accent-tint"
      >
        <span
          aria-hidden="true"
          class="cwa:mt-0.5 cwa:grid cwa:size-5 cwa:shrink-0 cwa:place-items-center cwa:rounded-full cwa:border-2 cwa:border-fg-muted cwa:group-data-[state=checked]/card:border-accent-fg"
        >
          <RadioGroupIndicator class="cwa:size-2.5 cwa:rounded-full cwa:bg-accent-fg" />
        </span>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="cwa:mt-0.5 cwa:size-5 cwa:shrink-0 cwa:text-fg-secondary"
          :data-glyph="card.value"
        >
          <template v-if="card.value === 'passkey'">
            <circle
              cx="8"
              cy="15"
              r="4"
            />
            <path d="m11 12 9-9M17 6l3 3M14 9l2 2" />
          </template>
          <template v-else>
            <rect
              x="6"
              y="2.5"
              width="12"
              height="19"
              rx="2"
            />
            <path d="M10.5 18.5h3" />
          </template>
        </svg>
        <span class="cwa:flex cwa:min-w-0 cwa:flex-1 cwa:flex-col cwa:gap-1">
          <span class="cwa:flex cwa:flex-wrap cwa:items-center cwa:justify-between cwa:gap-2">
            <span
              :id="`${id}-${card.value}-title`"
              class="cwa:font-semibold"
              data-testid="enrol-method-title"
            >{{ card.title }}</span>
            <CwaUiBadge
              v-if="card.recommended"
              :id="`${id}-${card.value}-badge`"
              tone="success"
            >
              Recommended
            </CwaUiBadge>
          </span>
          <span
            :id="`${id}-${card.value}-line`"
            class="cwa:text-helper cwa:text-fg-secondary"
          >{{ card.line }}</span>
        </span>
      </RadioGroupItem>
    </RadioGroupRoot>
  </div>
</template>
