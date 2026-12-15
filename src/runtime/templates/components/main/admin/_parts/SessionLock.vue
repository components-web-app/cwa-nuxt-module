<!-- The idle lock: Still there? warning, the in-place sign-in and the forced two-factor setup. -->
<script setup lang="ts">
import { useSignOut } from '#cwa/admin/account/sign-out'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
  DialogContent,
  DialogDescription,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { withoutTrailingSlash } from 'ufo'
import { useRouter } from '#app/composables/router'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import LoginPage from '#cwa/templates/components/main/auth/_parts/LoginPage.vue'
import AuthTemplate from '#cwa/templates/components/main/auth/_parts/AuthTemplate.vue'
import { dialogOpen, overlayOpen } from '#cwa/templates/components/core/ui/open-motion'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaLogin } from '#cwa/composables/public/cwa-login'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { formatCountdown } from '#cwa/api/retry-after'
import { idleMinutesLabel } from '#cwa/api/auth/sessions'
import { expiryLeadLabel, idleLimitMs, sessionLock, warningLeadLabel } from '#cwa/admin/account/session-lock'
import { failedSaves, onFailedSavesChange } from '#cwa/admin/saving/field-states'
import { loginPath } from '#build/cwa-login-path'

const TwoFactorPage = defineAsyncComponent(() => import('#cwa/templates/components/main/auth/_parts/TwoFactorPage.vue'))
const TwoFactorSetupPage = defineAsyncComponent(() => import('#cwa/templates/components/main/auth/_parts/TwoFactorSetupPage.vue'))
const SsoSignIn = defineAsyncComponent(() => import('#cwa/templates/components/core/sso/SsoSignIn.vue'))

const $cwa = useCwa()
const router = useRouter()
const toast = useCwaToast()
const lock = sessionLock($cwa)
const state = lock.state

const { error, submitting, signIn, credentials, step, challenge, code, trustDevice, twoFactorError, locked, verify, finishSignIn, restart } = useCwaLogin({
  onSignedIn: () => lock.signedIn(),
  stayOnPage: true,
})

const warning = computed(() => state.phase === 'warning')
const overlay = computed(() => state.phase === 'enrol' || state.phase === 'locked' || state.phase === 'switched')
const countdown = computed(() => formatCountdown(state.remaining))
const expiry = computed(() => state.warningFor === 'expiry')
const lead = computed(() => expiry.value ? expiryLeadLabel() : warningLeadLabel(idleLimitMs($cwa.auth.user) ?? Number.POSITIVE_INFINITY))
const renewing = computed(() => state.phase === 'locked' && state.reason === 'renewing')
const here = computed(() => router.currentRoute.value.fullPath)
const minutes = computed(() => $cwa.auth.user?.effectiveIdleTimeoutMinutes)
const WHY = {
  idle: () => `Signed out after ${minutes.value ? idleMinutesLabel(minutes.value) : 'a while'} idle, to keep the site safe.`,
  renewing: () => 'Sign in again to start a new session before this one reaches its time limit.',
  expired: () => 'Sessions end a set time after you sign in, so please sign in again.',
  revoked: () => 'You were signed out.',
  ended: () => 'Your session has ended, so nothing can be saved until you sign in again.',
  enrolled: () => 'Two-factor sign-in is on, so sign in again with your password, then confirm it\'s you.',
  skipped: () => 'You skipped setting up two-factor sign-in for now, so sign in again with your password.',
}
const why = computed(() => WHY[state.reason ?? 'ended']())
const ssoOnly = computed(() => $cwa.auth.user?.ssoOnly === true)
const failed = ref(failedSaves($cwa).size)
const unsaved = computed(() => $cwa.resourcesManager.requestCount.value > 0 || failed.value > 0)
const ENROL_SSO = 'Your account now needs a second step when you sign in. Sign out, then sign in again with your linked account to set it up.'
const heading = computed(() => state.phase === 'switched' ? `Signed in as ${state.signedInAs}` : state.phase === 'enrol' ? 'Set up two-factor sign-in' : renewing.value ? 'Start a new session' : 'Sign in again to carry on')
const summary = computed(() => state.phase === 'switched' ? 'The page has to reload.' : state.phase === 'enrol' ? (ssoOnly.value ? ENROL_SSO : 'Your account now needs a second step when you sign in. Changes not saved yet are kept and saved once you\'re signed in again.') : why.value)

watch(() => $cwa.auth.twoFactorEnrolmentRequired, (required) => {
  if (required) {
    lock.enrol()
  }
}, { immediate: true })

watch(() => state.phase, (phase, was) => {
  if (phase === 'locked') {
    restart()
    credentials.username = state.user?.username ?? ''
    credentials.password = ''
  }
  if (phase === 'active' && was === 'locked' && state.retryable) {
    const count = state.retryable
    toast.show({
      id: 'cwa-session-retry',
      tone: 'warning',
      title: `${count} ${count === 1 ? 'change wasn\'t' : 'changes weren\'t'} saved while you were signed out`,
      description: 'Retry sends them now.',
      actions: [{ label: 'Retry', primary: true, onClick: () => lock.retryFailed() }],
    })
  }
})

const stopFailed = onFailedSavesChange($cwa, () => {
  failed.value = failedSaves($cwa).size
})

onMounted(() => lock.start())
onBeforeUnmount(() => {
  stopFailed()
  if (state.phase === 'switched') {
    lock.reload()
  }
  lock.stop()
})

function stillHere() {
  lock.stillHere()
}

function overlayEscape(event: KeyboardEvent) {
  event.preventDefault()
  if (renewing.value) {
    lock.cancelRenew()
  }
}

function enrolled(how: 'enrolled' | 'skipped' = 'enrolled') {
  if (!lock.enrolled(how) && withoutTrailingSlash(router.currentRoute.value.path) !== loginPath) {
    router.push({ path: loginPath, query: { redirect: here.value } })
  }
}

function signInWithLinkedAccount() {
  const redirect = here.value
  return lock.leaveToSignIn(() => router.push({ path: loginPath, query: { redirect, cwa_force: 'true' } }))
}

const signOut = useSignOut()

async function signOutInstead() {
  await signOut()
  lock.reload()
}
</script>

<template>
  <AlertDialogRoot :open="warning">
    <AlertDialogPortal>
      <AlertDialogOverlay :class="['cwa:fixed cwa:inset-0 cwa:z-session cwa:bg-black/60', overlayOpen]" />
      <AlertDialogContent
        data-testid="session-still-there"
        :class="['cwa:admin-font cwa:fixed cwa:top-1/2 cwa:left-1/2 cwa:z-session cwa:w-[min(24rem,calc(100vw-2rem))] cwa:-translate-x-1/2 cwa:-translate-y-1/2 cwa:bg-surface-menu cwa:p-5 cwa:text-control cwa:text-fg cwa:shadow-popover cwa:outline-none', dialogOpen]"
        @escape-key-down.prevent="stillHere"
      >
        <AlertDialogTitle class="cwa:m-0 cwa:text-confirm cwa:text-fg">
          {{ expiry ? 'Your session is ending' : 'Still there?' }}
        </AlertDialogTitle>
        <AlertDialogDescription
          as="div"
          class="cwa:mt-2 cwa:flex cwa:flex-col cwa:gap-2 cwa:text-fg-secondary"
        >
          <p class="cwa:m-0">
            {{ expiry ? 'Your session is reaching its time limit, so you\'ll be asked to sign in again in' : 'You haven\'t done anything for a while. To keep the site safe, you\'ll be asked to sign in again in' }}
            <span
              class="cwa:font-semibold cwa:text-fg cwa:tabular-nums"
              aria-hidden="true"
              data-testid="session-countdown"
            >{{ countdown }}</span><span class="cwa:sr-only">{{ lead }}</span>.
          </p>
          <p class="cwa:m-0">
            If you're signed out, this page stays as it is, and changes not saved yet are saved once you sign in again.
          </p>
        </AlertDialogDescription>
        <div class="cwa:mt-5 cwa:flex cwa:justify-end cwa:gap-2">
          <CwaUiButton
            :variant="expiry ? 'soft' : 'solid'"
            :label="expiry ? 'Later' : 'I\'m here'"
            data-testid="session-here"
            @click="stillHere"
          />
          <CwaUiButton
            v-if="expiry"
            variant="solid"
            label="Sign in again now"
            data-testid="session-renew"
            @click="lock.renew()"
          />
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
  <DialogRoot :open="overlay">
    <DialogPortal>
      <DialogContent
        data-testid="session-lock"
        class="cwa:admin-font cwa:fixed cwa:inset-0 cwa:z-session cwa:overflow-y-auto cwa:bg-stone-950 cwa:outline-none"
        @escape-key-down="overlayEscape"
        @pointer-down-outside.prevent
        @focus-outside.prevent
        @interact-outside.prevent
      >
        <DialogTitle class="cwa:sr-only">
          {{ heading }}
        </DialogTitle>
        <DialogDescription class="cwa:sr-only">
          {{ summary }}
        </DialogDescription>
        <AuthTemplate
          v-if="state.phase === 'switched'"
          :title="`Signed in as ${state.signedInAs}`"
          :submitting="false"
          submit-button-text="Reload the page"
          :main="false"
          data-testid="session-switched"
          @submit="lock.reload()"
        >
          <p class="cwa:m-0 cwa:text-fg-secondary">
            The changes {{ state.user?.username }} hadn't saved yet are discarded, so nothing is saved under your name that you didn't do.
          </p>
          <p class="cwa:m-0 cwa:font-semibold">
            Reload the page to carry on as {{ state.signedInAs }}.
          </p>
        </AuthTemplate>
        <AuthTemplate
          v-else-if="state.phase === 'enrol' && ssoOnly"
          title="Set up two-factor sign-in"
          :submitting="false"
          submit-button-text="Sign out and sign in again"
          :main="false"
          data-testid="session-enrol-sso"
          @submit="signInWithLinkedAccount"
        >
          <p class="cwa:m-0 cwa:text-fg-secondary">
            {{ ENROL_SSO }}
          </p>
          <p
            v-if="unsaved"
            class="cwa:m-0 cwa:font-semibold"
            data-testid="session-enrol-unsaved"
          >
            Changes not saved yet are lost.
          </p>
        </AuthTemplate>
        <TwoFactorSetupPage
          v-else-if="state.phase === 'enrol'"
          confirm-password
          restart-text="Sign out instead, losing changes not saved yet"
          :main="false"
          @done="enrolled()"
          @skipped="enrolled('skipped')"
          @restart="signOutInstead"
        />
        <TwoFactorPage
          v-else-if="step === 'code'"
          v-model:code="code"
          v-model:trust-device="trustDevice"
          :methods="challenge?.methods ?? []"
          :trusted-device-days="challenge?.trustedDeviceDays"
          :submitting="submitting"
          :locked="locked"
          :error="twoFactorError"
          :main="false"
          @verify="verify"
          @restart="restart"
        />
        <TwoFactorSetupPage
          v-else-if="step === 'setup'"
          :main="false"
          @done="finishSignIn"
          @skipped="finishSignIn"
          @restart="restart"
        />
        <LoginPage
          v-else
          v-model="credentials"
          :title="heading"
          :error="error"
          :submitting="submitting"
          submit-button-text="Sign in"
          :main="false"
          @submit="signIn"
        >
          <template #header>
            <div
              class="cwa:flex cwa:flex-col cwa:gap-2 cwa:text-fg-secondary"
              data-testid="session-lock-why"
            >
              <p class="cwa:m-0">
                {{ why }}
              </p>
              <p class="cwa:m-0">
                This page stays as it is. Changes not saved yet are kept and saved once you're back.
              </p>
              <p
                v-if="$cwa.auth.user?.ssoOnly"
                class="cwa:m-0"
              >
                Signing in with a linked account opens a new tab. Come back to this one when you're done.
              </p>
            </div>
          </template>
          <template #footer>
            <div>
              <button
                v-if="renewing"
                type="button"
                class="cwa:inline-flex cwa:min-h-target cwa:cursor-pointer cwa:items-center cwa:border-0 cwa:bg-transparent cwa:p-0 cwa:text-label cwa:text-fg-muted cwa:underline cwa:underline-offset-4 cwa:outline-1 cwa:outline-transparent cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
                data-testid="session-renew-cancel"
                @click="lock.cancelRenew()"
              >
                Not now
              </button>
              <button
                v-else
                type="button"
                class="cwa:inline-flex cwa:min-h-target cwa:cursor-pointer cwa:items-center cwa:border-0 cwa:bg-transparent cwa:p-0 cwa:text-label cwa:text-fg-muted cwa:underline cwa:underline-offset-4 cwa:outline-1 cwa:outline-transparent cwa:hover:text-fg cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg"
                data-testid="session-sign-out"
                @click="signOutInstead"
              >
                Sign out instead, losing changes not saved yet
              </button>
            </div>
          </template>
          <template #after>
            <SsoSignIn
              :redirect="here"
              new-tab
            />
          </template>
        </LoginPage>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
