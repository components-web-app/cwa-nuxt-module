<!-- CwaErrorPage: the error page, with status, message, stack trace in development and a way home. -->
<script setup lang="ts">
import type { NuxtError } from 'nuxt/app'
import { onMounted, ref, computed } from 'vue'
import { navigateTo, useHead, useRoute } from '#imports'
import { useCwa } from '#cwa/composables/public/cwa'
import BackgroundParticles from '../core/ui/BackgroundParticles.vue'
import { loginPath } from '#build/cwa-login-path'

const props = defineProps<{
  error: NuxtError
}>()
// Deliberately prevent reactive update when error is cleared
const _error = props.error

// TODO: extract to a separate utility
const stacktrace = _error.stack
  ? _error.stack
      .split('\n')
      .splice(1)
      .map((line: string) => {
        const text = line
          .replace('webpack:/', '')
          .replace('.vue', '.js') // TODO: Support sourcemap
          .trim()
        return {
          text,
          internal: (line.includes('node_modules') && !line.includes('.cache'))
            || line.includes('internal')
            || line.includes('new Promise'),
        }
      }).map((i: { text: string, internal: boolean }) => `<span class="stack${i.internal ? ' internal' : ''}">${i.text}</span>`).join('\n')
  : ''

const $route = useRoute()
const $cwa = useCwa()

const statusCode = Number(_error.statusCode || 500)

const statusMessages: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'This Page Doesn’t Exist',
  405: 'Method Not Allowed',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  418: 'I’m a Teapot ☕️',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
}

const is404 = statusCode === 404
const isAuthError = [401, 403].includes(statusCode)

function readErrorData(data: unknown) {
  if (typeof data !== 'string') {
    return data as { apiUnreachable?: boolean } | undefined
  }
  try {
    return JSON.parse(data) as { apiUnreachable?: boolean }
  }
  catch {
    return undefined
  }
}
const apiUnreachable = readErrorData(_error.data)?.apiUnreachable === true
const isEmptySite = is404 && $route.path === '/'
const showSignIn = !apiUnreachable && (isAuthError || isEmptySite)

const statusMessage = computed(() => {
  if (apiUnreachable) {
    return 'The site’s API isn’t responding yet'
  }
  if (isEmptySite) {
    return 'No page here yet'
  }
  if (statusMessages[statusCode]) {
    return statusMessages[statusCode]
  }
  if (_error.statusMessage) {
    return _error.statusMessage
  }
  return 'Internal Server Error'
})

const description = computed(() => {
  if (apiUnreachable) {
    return 'Please try again in a moment.'
  }
  if (isEmptySite) {
    return 'Sign in to create one.'
  }
  return _error.message || _error.toString()
})
const stack = import.meta.dev && !is404 ? _error.message || `${stacktrace}` : undefined

useHead({
  bodyAttrs: {
    class: 'cwa:h-full cwa:bg-white cwa:dark:bg-black',
  },
  htmlAttrs: {
    class: 'cwa:h-full',
  },
})

const showingErrorPage = ref(false)
onMounted(() => {
  showingErrorPage.value = true
})
</script>

<template>
  <div
    class="cwa:h-full cwa:relative cwa:z-overlay cwa:transition-opacity cwa:duration-300"
    :class="[showingErrorPage ? 'cwa:opacity-100' : 'cwa:opacity-0']"
  >
    <BackgroundParticles class="cwa:absolute cwa:inset-0 cwa:-z-10 cwa:opacity-30 cwa:invert cwa:dark:invert-0" />
    <main class="cwa:h-full cwa:flex cwa:flex-col cwa:p-6 cwa:lg:p-8">
      <div class="cwa:flex cwa:justify-center cwa:grow cwa:h-full cwa:items-center">
        <div class="cwa:text-center">
          <p class="cwa:text-base cwa:font-semibold cwa:text-blue-600">
            {{ statusCode }}
          </p>
          <h1 class="cwa:mt-4 cwa:text-balance cwa:text-4xl cwa:font-semibold cwa:tracking-tight cwa:text-gray-900 cwa:dark:text-stone-100 cwa:sm:text-6xl">
            {{ statusMessage }}
          </h1>
          <p class="cwa:mt-6 cwa:text-pretty cwa:wrap-anywhere cwa:text-lg cwa:font-medium cwa:text-stone-400 cwa:sm:text-xl/8">
            {{ statusMessage === description ? '' : description }}
          </p>
          <div
            v-if="stack"
            class="cwa:text-left cwa:bg-black/5 cwa:bg-white cwa:dark:bg-white/10 cwa:flex-1 cwa:h-auto cwa:overflow-y-auto cwa:rounded-md cwa:text-stone-400 cwa:mt-8"
          >
            <pre
              class="cwa:font-light cwa:leading-tight cwa:p-4 cwa:text-sm cwa:whitespace-pre-wrap cwa:wrap-anywhere cwa:z-10"
              v-html="stack"
            />
          </div>
          <div
            data-testid="error-actions"
            class="cwa:mt-10 cwa:flex cwa:flex-col cwa:items-center cwa:justify-center cwa:gap-y-6"
          >
            <button
              v-if="$route.path !== '/'"
              class="cwa:cursor-pointer cwa:rounded-md cwa:bg-blue-600 cwa:px-3.5 cwa:py-2.5 cwa:text-sm cwa:font-semibold cwa:text-white cwa:shadow-sm cwa:hover:bg-indigo-500 cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-blue-600"
              @click="navigateTo('/')"
            >
              Go back home
            </button>
            <CwaLink
              v-if="showSignIn"
              :to="loginPath"
              class="cwa:cursor-pointer cwa:rounded-md cwa:bg-white/20 cwa:px-3.5 cwa:py-1.5 cwa:text-xs cwa:font-semibold cwa:text-white cwa:shadow-sm cwa:hover:bg-indigo-500 cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-blue-600"
            >
              Sign in
            </CwaLink>
          </div>
        </div>
      </div>
      <div class="cwa:justify-center cwa:gap-y-2 cwa:flex cwa:h-auto cwa:grow-0 cwa:flex-col cwa:text-center cwa:pb-2 cwa:pt-6">
        <div class="cwa:justify-center cwa:flex">
          <CwaLogo class="cwa:h-6 cwa:w-auto cwa:text-stone-300" />
        </div>
        <ClientOnly>
          <div class="cwa:text-sm cwa:text-stone-400">
            Are you the owner of this website?
            <NuxtLink
              v-if="$cwa.auth.isAdmin.value || $cwa.auth.hasRole('ROLE_USER_ADMIN')"
              :to="$cwa.auth.isAdmin.value ? '/_cwa/layouts' : '/_cwa/users'"
              class="cwa:font-semibold cwa:hover:text-dark cwa:dark:hover:text-white"
            >Go to admin <span aria-hidden="true">&rarr;</span></NuxtLink>
            <NuxtLink
              v-else
              :to="loginPath"
              class="cwa:font-semibold cwa:hover:text-dark cwa:dark:hover:text-white"
            >Sign in <span aria-hidden="true">&rarr;</span></NuxtLink>
          </div>
        </ClientOnly>
      </div>
    </main>
  </div>
</template>
