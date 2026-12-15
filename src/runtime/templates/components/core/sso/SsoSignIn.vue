<!-- The sign-in page's single sign-on buttons, one link per provider the API offers. -->
<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import ProviderLogo from './ProviderLogo.vue'
import { readSsoProviders, ssoStartHref } from '#cwa/api/auth/sso'
import type { SsoProvider } from '#cwa/api/auth/sso'
import { rememberSsoSignIn } from '#cwa/api/auth/sso-landing'
import { useCwa } from '#cwa/composables/public/cwa'

const { redirect, newTab = false } = defineProps<{ redirect: string, newTab?: boolean }>()

const brands: Record<string, Record<string, string>> = {
  google: { backgroundColor: '#131314', color: '#E3E3E3', boxShadow: 'inset 0 0 0 1px #8E918F' },
  microsoft: { backgroundColor: '#2F2F2F', color: '#FFFFFF', boxShadow: 'inset 0 0 0 1px #8C8C8C' },
  github: { backgroundColor: '#24292F', color: '#FFFFFF', boxShadow: 'inset 0 0 0 1px #8C959F' },
}

const $cwa = useCwa()
const providers = shallowRef<SsoProvider[]>([])

onMounted(async () => {
  try {
    providers.value = await readSsoProviders($cwa)
  }
  catch {
    providers.value = []
  }
})
</script>

<template>
  <div
    v-if="providers.length"
    class="cwa:mt-stack"
    data-testid="sso-sign-in"
  >
    <p
      class="cwa:my-stack cwa:flex cwa:items-center cwa:gap-3 cwa:text-helper cwa:text-fg-muted cwa:before:h-px cwa:before:flex-1 cwa:before:bg-line cwa:after:h-px cwa:after:flex-1 cwa:after:bg-line"
    >
      or
    </p>
    <ul
      aria-label="Other ways to sign in"
      class="cwa:m-0 cwa:flex cwa:list-none cwa:flex-col cwa:gap-y-2 cwa:p-0"
    >
      <li
        v-for="provider in providers"
        :key="provider.id"
      >
        <a
          :href="ssoStartHref(provider, redirect)"
          :target="newTab ? '_blank' : undefined"
          :rel="newTab ? 'noopener' : undefined"
          :style="brands[provider.preset]"
          :class="brands[provider.preset] ? undefined : 'cwa:bg-field cwa:text-fg cwa:inset-ring cwa:inset-ring-line cwa:hover:bg-field-hover'"
          class="cwa:flex cwa:h-control cwa:w-full cwa:items-center cwa:justify-center cwa:gap-[10px] cwa:rounded cwa:px-3 cwa:text-control cwa:font-medium cwa:no-underline cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg cwa:pointer-coarse:h-hit"
          :data-sso-provider="provider.preset"
          @click="rememberSsoSignIn(provider)"
        >
          <ProviderLogo
            :preset="provider.preset"
            class="cwa:size-5 cwa:shrink-0"
          />
          <span>{{ brands[provider.preset] ? 'Sign in with' : 'Continue with' }} {{ provider.name }}<span
            v-if="newTab"
            class="cwa:sr-only"
          > (opens a new tab)</span></span>
        </a>
      </li>
    </ul>
  </div>
</template>
