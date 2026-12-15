<!-- The Allow screen where a signed-in user connects an assistant. -->
<template>
  <main class="cwa:admin-font cwa:box-border cwa:flex cwa:min-h-dvh cwa:w-full cwa:min-w-0 cwa:justify-center cwa:bg-surface cwa:px-4 cwa:py-8 cwa:text-control cwa:text-fg cwa:sm:items-center">
    <div
      class="cwa:w-full cwa:min-w-0 cwa:max-w-lg"
      :aria-busy="state === 'loading' ? 'true' : undefined"
      :data-state="state"
      data-testid="assistant-connect"
    >
      <h1
        ref="heading"
        tabindex="-1"
        class="cwa:m-0 cwa:text-title cwa:text-fg cwa:outline-1 cwa:outline-transparent"
      >
        {{ title }}
      </h1>
      <p
        role="status"
        class="cwa:m-0 cwa:text-fg cwa:not-empty:mt-4"
        data-testid="assistant-notice"
      >
        {{ notice }}
      </p>
      <Spinner
        v-if="state === 'loading'"
        size="md"
        class="cwa:mt-6"
      />
      <template v-else-if="state === 'ready' && request && user">
        <div class="cwa:mt-6 cwa:border cwa:border-line cwa:p-4">
          <p class="cwa:m-0 cwa:text-label cwa:text-fg-muted">
            Your answer goes to
          </p>
          <p
            class="cwa:m-0 cwa:mt-1 cwa:break-all cwa:font-mono cwa:text-title cwa:text-fg"
            data-testid="assistant-redirect-host"
          >
            <bdi>{{ request.redirectHost }}</bdi>
          </p>
          <p
            class="cwa:m-0 cwa:mt-1 cwa:break-all cwa:font-mono cwa:text-control cwa:text-fg-secondary"
            data-testid="assistant-redirect-uri"
          >
            <bdi>{{ request.redirectUri }}</bdi>
          </p>
          <p
            v-if="isAppOnThisComputer(request.redirectHost)"
            class="cwa:m-0 cwa:mt-1 cwa:text-fg-secondary"
          >
            an app on this computer
          </p>
        </div>
        <CwaUiDetailList
          class="cwa:mt-6"
          :items="details"
        >
          <template #value="{ item }">
            <bdi class="cwa:line-clamp-3 cwa:wrap-anywhere">{{ item.value }}</bdi>
          </template>
        </CwaUiDetailList>
        <h2 class="cwa:m-0 cwa:mt-6 cwa:text-label cwa:text-fg">
          It will be able to
        </h2>
        <ul
          class="cwa:m-0 cwa:mt-1.5 cwa:list-disc cwa:ps-5 cwa:text-fg-secondary"
          data-testid="assistant-permissions"
        >
          <li
            v-for="permission in permissions"
            :key="permission"
            class="cwa:wrap-anywhere"
          >
            <bdi>{{ PERMISSIONS.get(permission) ?? permission }}</bdi>
          </li>
        </ul>
        <p
          v-if="permissions.every(permission => PERMISSIONS.has(permission))"
          class="cwa:m-0 cwa:mt-1.5 cwa:text-fg-secondary"
        >
          {{ liveChanges ? 'It can\'t delete anything.' : 'It can\'t publish or delete anything.' }}
        </p>
        <section
          v-if="request.liveChangesOffered && !liveUnavailable"
          class="cwa:mt-6"
          data-testid="assistant-live"
        >
          <h2 class="cwa:m-0 cwa:text-label cwa:text-fg">
            Live changes
          </h2>
          <p class="cwa:m-0 cwa:mt-1.5 cwa:text-fg-secondary">
            {{ LIVE_CHANGES_EXPLAINED }} It can never delete anything.
          </p>
          <CwaUiToggle
            class="cwa:mt-2"
            label="Let it make live changes"
            :model-value="liveChanges"
            :disabled="answering !== undefined || !!publishReason"
            :disabled-reason="publishReason"
            @update:model-value="switchLive(!!$event)"
          />
        </section>
        <CwaUiAlert
          class="cwa:mt-6"
          tone="warning"
          title="Only allow this if you just started connecting an assistant yourself."
        />
        <div role="alert">
          <CwaUiAlert
            v-if="failedAnswer !== undefined"
            class="cwa:mt-4"
            tone="danger"
            title="Your answer couldn't be sent."
            data-testid="assistant-failed"
          >
            <p class="cwa:m-0">
              Check your connection, then try again.
            </p>
            <template #actions>
              <CwaUiButton
                :label="failedAnswer ? 'Retry Allow' : 'Retry Cancel'"
                data-testid="assistant-retry"
                @click="decide(failedAnswer)"
              />
            </template>
          </CwaUiAlert>
        </div>
        <div class="cwa:mt-6 cwa:flex cwa:flex-wrap cwa:gap-actions">
          <CwaUiButton
            label="Cancel"
            :loading="answering === false"
            :disabled="answering === true"
            data-testid="assistant-cancel"
            @click="decide(false)"
          />
          <CwaUiButton
            variant="solid"
            label="Allow"
            :loading="answering === true"
            :disabled="answering === false"
            data-testid="assistant-allow"
            @click="decide(true)"
          />
        </div>
      </template>
      <template v-else>
        <p class="cwa:m-0 cwa:mt-4 cwa:text-fg-secondary cwa:wrap-anywhere">
          {{ explanation }}
        </p>
        <CwaUiButton
          v-if="state === 'unreachable'"
          class="cwa:mt-6"
          label="Try again"
          data-testid="assistant-reload"
          @click="load()"
        />
      </template>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import { withoutTrailingSlash } from 'ufo'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiDetailList from '#cwa/templates/components/ui/DetailList.vue'
import CwaUiToggle from '#cwa/templates/components/ui/Toggle.vue'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import { needsSsoReauthentication } from '#cwa/api/auth/sso'
import type { CwaConfirmFactor, CwaConfirmPassword } from '#cwa/types/confirm'
import { stepUpPassword } from '#cwa/api/auth/two-factor'
import type { CwaUser } from '#cwa/storage/stores/auth/state'
import { assistantRedirectTarget, assistantRequestId, decideAssistantRequest, isAppOnThisComputer, LIVE_CHANGES_PERMISSION, liveChangesConfirm, liveChangesRefusal, readAssistantRequest } from '#cwa/api/auth/assistant-connections'
import type { AssistantAuthorizationRequest, AssistantDecision } from '#cwa/api/auth/assistant-connections'
import { PUBLISH_REASON } from '#cwa/admin/publish-permission'
import { loginPath } from '#build/cwa-login-path'
import { definePageMeta, navigateTo, useHead, useRoute } from '#imports'

definePageMeta({
  name: '_cwa-connect',
  layout: false,
  pageTransition: false,
  cwa: {
    admin: true,
  },
})

useHead({
  title: 'Connect an assistant',
  bodyAttrs: {
    class: 'cwa:bg-surface',
  },
})

const PERMISSIONS = new Map([
  ['content:read', 'Read this site\'s content, including drafts and pages that aren\'t live'],
  ['content:draft', 'Make changes as drafts, for someone to check and publish'],
  [LIVE_CHANGES_PERMISSION, 'Make live changes: publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft'],
])
const LIVE_CHANGES_EXPLAINED = 'With live changes on, it can also publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft, with nobody checking first.'
const MISCLICK_GUARD = 700

type State = 'loading' | 'ready' | 'missing' | 'expired' | 'refused' | 'no-role' | 'unreachable' | 'unsafe' | 'framed'

const $cwa = useCwa()
const confirm = useCwaConfirm()
const ssoStepUp = useSsoStepUp()
const LIVE_STEP = { button: 'Live changes' }
const route = useRoute()
const id = assistantRequestId(route.query.request)

const state = ref<State>('loading')
const request = shallowRef<AssistantAuthorizationRequest>()
const refusedHost = ref('')
const user = shallowRef<CwaUser>()
const notice = ref('')
const answering = ref<boolean>()
const failedAnswer = ref<boolean>()
const liveChanges = ref(false)
const liveUnavailable = ref(false)
const publishReason = computed(() => user.value?.canPublish === false ? PUBLISH_REASON : undefined)
let livePassword: string | undefined
let liveCode: CwaConfirmFactor | undefined
const heading = useTemplateRef<HTMLElement>('heading')
let shownAt = 0

const titles: Record<State, string> = {
  'loading': 'Loading the request',
  'ready': 'Allow an assistant to use this site?',
  'missing': 'This link isn\'t complete',
  'expired': 'This request can\'t be used',
  'refused': 'This assistant isn\'t on your list',
  'no-role': 'Your account can\'t connect an assistant',
  'unreachable': 'The request couldn\'t be loaded',
  'unsafe': 'We stopped before leaving this site',
  'framed': 'Open this page on its own',
}
const title = computed(() => titles[state.value])

const explanation = computed(() => ({
  'loading': '',
  'ready': '',
  'missing': 'Go back to your assistant and connect again.',
  'expired': 'It has expired, was already answered, or was started in another browser. Go back to your assistant and connect again in this browser.',
  'refused': `${refusedHost.value} isn't on your list of allowed assistants, so it wasn't allowed. If you trust it, add it under Assistants in My profile, then start again from your assistant.`,
  'no-role': `You're signed in as ${user.value?.username}. Only someone who can edit this site's content can connect an assistant.`,
  'unreachable': 'Check your connection, then try again.',
  'unsafe': `The address to go back to isn't a safe one at ${request.value?.redirectHost}, so it wasn't opened. If you pressed Allow, look under Assistants in My profile and disconnect anything you don't know.`,
  'framed': 'It is being shown inside another page, so it can\'t be used here.',
})[state.value])

const permissions = computed(() => request.value && liveChanges.value ? [...request.value.permissions, LIVE_CHANGES_PERMISSION] : request.value?.permissions ?? [])

const details = computed(() => [
  { label: 'Name it gave itself', value: request.value?.clientName },
  ...(request.value?.clientHost ? [{ label: 'Its website', value: request.value.clientHost }] : []),
  { label: 'This site', value: window.location.host },
  { label: 'You\'re signed in as', value: user.value?.username },
])

function statusOf(error: unknown) {
  return (error as FetchError).statusCode
}

async function readUser() {
  try {
    const me = await $cwa.cwaFetch.fetch<CwaUser>('/me', { timeout: 10000, cache: 'no-store' })
    if (!me?.['@id']) {
      throw new Error('The API did not say who is signed in')
    }
    return me
  }
  catch (error) {
    if (statusOf(error) !== 401) {
      throw new Error('Could not read who is signed in', { cause: error })
    }
    await navigateTo({ path: loginPath, query: { redirect: `${route.path}?request=${id}` } }, { replace: true })
  }
}

function switchOff() {
  liveChanges.value = false
  livePassword = undefined
  liveCode = undefined
}

function confirmLive(asked: AssistantAuthorizationRequest, password: CwaConfirmPassword) {
  return confirm({ ...liveChangesConfirm(`“${asked.clientName}”`), password: stepUpPassword($cwa, password, user.value) })
}

async function switchLive(on: boolean) {
  const asked = request.value
  if (!on || !asked) {
    switchOff()
    return
  }
  if (!await ssoStepUp.ready(LIVE_STEP, user.value)) {
    return
  }
  let given: string | undefined
  let code: CwaConfirmFactor | undefined
  await confirmLive(asked, {
    submit: async (password, twoFactorCode) => {
      given = password
      code = twoFactorCode
      return undefined
    },
  })
  if (given !== undefined && request.value === asked && answering.value === undefined) {
    livePassword = given
    liveCode = code
    liveChanges.value = true
  }
}

function refuse(host: string) {
  refusedHost.value = host
  state.value = 'refused'
}

async function load(message = '') {
  if (!id) {
    state.value = 'missing'
    return
  }
  state.value = 'loading'
  request.value = undefined
  failedAnswer.value = undefined
  answering.value = undefined
  liveUnavailable.value = false
  switchOff()
  notice.value = ''
  try {
    user.value = await readUser()
    if (!user.value) {
      return
    }
    const read = await readAssistantRequest($cwa, id)
    if (read.status === 'host_not_allowed') {
      refuse(read.redirectHost)
      return
    }
    request.value = read
    notice.value = message
    shownAt = performance.now()
    state.value = 'ready'
  }
  catch (error) {
    const status = statusOf(error)
    state.value = status === 404 ? 'expired' : status === 403 ? 'no-role' : 'unreachable'
  }
}

async function decide(approved: boolean) {
  const asked = request.value
  if (answering.value !== undefined || !asked || !id) {
    return
  }
  if (approved && performance.now() - shownAt < MISCLICK_GUARD) {
    notice.value = 'Check the details, then press Allow again.'
    return
  }
  answering.value = approved
  failedAnswer.value = undefined
  notice.value = ''
  const live = approved && liveChanges.value
  const refused = await send(asked, approved, live ? livePassword : undefined, live ? liveCode : undefined)
  if (refused === undefined) {
    return
  }
  const confirmed = await confirmLive(asked, { error: refused, submit: (password, code) => send(asked, true, password, code) })
  if (!confirmed && request.value === asked && answering.value === true) {
    switchOff()
    answering.value = undefined
    notice.value = 'Live changes are off. Press Allow to connect it without them.'
  }
}

async function send(asked: AssistantAuthorizationRequest, approved: boolean, password?: string, twoFactorCode?: CwaConfirmFactor) {
  try {
    const now = await readUser()
    if (!now) {
      return
    }
    if (now['@id'] !== user.value?.['@id']) {
      await load('You\'re signed in as someone else now. Check the details and answer again.')
      return
    }
    const decision: AssistantDecision = password === undefined ? { approved, csrfToken: asked.csrfToken } : { approved, csrfToken: asked.csrfToken, liveChanges: true, password, ...(twoFactorCode === undefined ? {} : { twoFactorCode }) }
    if (password !== undefined) {
      livePassword = password
      liveCode = twoFactorCode
    }
    const target = assistantRedirectTarget(await decideAssistantRequest($cwa, id!, decision), asked.redirectHost)
    switchOff()
    if (!target) {
      state.value = 'unsafe'
      return
    }
    window.location.replace(target)
  }
  catch (error) {
    if (password !== undefined && needsSsoReauthentication(error)) {
      switchOff()
      answering.value = undefined
      notice.value = 'Live changes are off. Press Allow to connect it without them.'
      await ssoStepUp.reauthenticate(LIVE_STEP)
      return
    }
    const status = statusOf(error)
    const live = password === undefined ? undefined : liveChangesRefusal(error, twoFactorCode ? 'code' : 'password')
    if (live && 'password' in live) {
      return live.password
    }
    if (live && 'twoFactor' in live) {
      return live
    }
    if (live) {
      liveUnavailable.value = true
      switchOff()
      answering.value = undefined
      notice.value = 'cannotPublish' in live
        ? 'Your account can\'t publish, so it can\'t give an assistant live changes. Press Allow to connect it without them.'
        : 'Live changes aren\'t available on this site, so they\'re off. Press Allow to connect it without them.'
      return
    }
    if (status === 404) {
      state.value = 'expired'
      return
    }
    if (status === 409) {
      refuse((error as FetchError).data?.redirectHost ?? asked.redirectHost)
      return
    }
    if (status === 403) {
      await load('Your answer wasn\'t accepted. Check the details and answer again.')
      return
    }
    answering.value = undefined
    failedAnswer.value = approved
  }
}

function servedHere() {
  const [loaded] = performance.getEntriesByType('navigation')
  return !loaded || withoutTrailingSlash(new URL(loaded.name).pathname) === withoutTrailingSlash(window.location.pathname)
}

function onFocus() {
  shownAt = performance.now()
}

function onPageShow(event: PageTransitionEvent) {
  event.persisted && load()
}

watch(state, async () => {
  await nextTick()
  heading.value?.focus()
})

onMounted(() => {
  if (window.top !== window.self) {
    state.value = 'framed'
    return
  }
  if (!servedHere()) {
    window.location.reload()
    return
  }
  window.addEventListener('focus', onFocus)
  window.addEventListener('pageshow', onPageShow)
  ssoStepUp.showLanding()
  load()
})

onBeforeUnmount(() => {
  livePassword = undefined
  window.removeEventListener('focus', onFocus)
  window.removeEventListener('pageshow', onPageShow)
})
</script>
