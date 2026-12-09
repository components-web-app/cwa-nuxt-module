<script setup lang="ts">
import { computed, onMounted, provide, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import OrphanRow from '../admin/OrphanRow.vue'
import ProviderLogo from './ProviderLogo.vue'
import { createAnnouncer } from '#cwa/templates/components/core/ui/field-context'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { isLastWayToSignIn, isSsoProviderUnavailable, needsSsoReauthentication, readSsoIdentities, ssoReauthenticationPending, readSsoProviders, ssoLinkError, ssoNavigation, startSsoLink, unlinkSsoIdentity } from '#cwa/api/sso'
import type { SsoIdentity, SsoProvider } from '#cwa/api/sso'
import { recalledSsoProvider, rememberSsoProvider, SSO_LANDING_KEYS } from '#cwa/api/sso-landing'
import { stepUpPassword, stepUpRefusal, twoFactorRefusal } from '#cwa/api/two-factor'
import type { CwaConfirmFactor } from '#cwa/composables/cwa-confirm'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import type { SsoStepUp } from '#cwa/composables/sso-step-up'
import { formatDateTime } from '#cwa/resources/date-time-input'

const available = defineModel<boolean>('available')

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const router = useRouter()
const stepUp = useSsoStepUp()
const { message, announce } = createAnnouncer()
provide(announceKey, announce)

const providers = shallowRef<SsoProvider[]>([])
const identities = shallowRef<SsoIdentity[]>()
const loadFailed = ref(false)
const busy = ref<string>()

interface Row {
  id: string
  name: string
  preset: string
  identity?: SsoIdentity
}

const rows = computed<Row[]>(() => {
  const linked = identities.value ?? []
  const offered = providers.value.map(provider => ({ id: provider.id, name: provider.name, preset: provider.preset, identity: linked.find(identity => identity.provider === provider.id) }))
  const others = linked.filter(identity => !providers.value.some(provider => provider.id === identity.provider)).map(identity => ({ id: identity.provider, name: identity.name || identity.provider, preset: identity.provider, identity }))
  return [...offered, ...others]
})

const names = computed(() => {
  const all = providers.value.map(provider => provider.name)
  const last = all.pop()
  return all.length ? `${all.join(', ')} or ${last}` : last
})

function nameOf(id: string) {
  return providers.value.find(provider => provider.id === id)?.name ?? identities.value?.find(identity => identity.provider === id)?.name ?? recalledSsoProvider() ?? id
}

async function loadIdentities() {
  try {
    identities.value = await readSsoIdentities($cwa)
    loadFailed.value = false
  }
  catch {
    loadFailed.value = true
  }
}

async function load() {
  try {
    providers.value = await readSsoProviders($cwa)
  }
  catch {
    providers.value = []
  }
  available.value = providers.value.length > 0
  if (providers.value.length) {
    await loadIdentities()
  }
}

function showLanding(reauthenticating: boolean) {
  const query = router.currentRoute.value.query
  const linked = typeof query.sso_linked === 'string' ? query.sso_linked : undefined
  const error = typeof query.sso_error === 'string' && !reauthenticating ? query.sso_error : undefined
  if (!linked && !error) {
    return
  }
  if (linked) {
    toast.show({ tone: 'success', title: `${nameOf(linked)} account linked`, description: `You can now sign in with ${nameOf(linked)}.` })
  }
  else {
    toast.show({ tone: 'error', title: ssoLinkError(error!, recalledSsoProvider() ?? 'the provider') })
  }
  const kept = Object.fromEntries(Object.entries(query).filter(([key]) => !(SSO_LANDING_KEYS as readonly string[]).includes(key)))
  router.replace({ path: router.currentRoute.value.path, query: kept, hash: '#security' })
}

onMounted(async () => {
  const reauthenticating = ssoReauthenticationPending()
  await load()
  showLanding(reauthenticating)
})

function linkStep(row: Row, button: string): SsoStepUp {
  return { button, beside: row.name, hash: '#security' }
}

function proofOf(password: string, code?: CwaConfirmFactor) {
  return { password: password || undefined, twoFactorCode: code }
}

async function link(row: Row) {
  busy.value = row.id
  const step = linkStep(row, row.identity ? 'Link again' : 'Link')
  if (!await stepUp.ready(step)) {
    busy.value = undefined
    return
  }
  rememberSsoProvider(row.name)
  const redirect = router.currentRoute.value.path
  let url: string | undefined
  let failure: unknown
  let reauthenticate = false
  try {
    url = await startSsoLink($cwa, row.id, redirect)
  }
  catch (error) {
    const refusal = twoFactorRefusal(error)
    if (needsSsoReauthentication(error)) {
      reauthenticate = true
    }
    else if (refusal.kind === 'password' || refusal.kind === 'code') {
      await confirm({
        title: `Link your ${row.name} account`,
        description: `After you confirm, ${row.name} asks you to sign in and allow it, then sends you back here. You can then sign in with ${row.name}.`,
        keep: 'Cancel',
        go: 'Continue',
        tone: 'accent',
        password: stepUpPassword($cwa, {
          ...(refusal.kind === 'code' ? { given: '', twoFactor: { methods: refusal.methods } } : {}),
          submit: async (password: string, code?: CwaConfirmFactor) => {
            try {
              url = await startSsoLink($cwa, row.id, redirect, proofOf(password, code))
              return undefined
            }
            catch (caught) {
              const refused = stepUpRefusal(caught, code ? 'code' : 'password')
              if (refused) {
                return refused
              }
              reauthenticate = needsSsoReauthentication(caught)
              failure = reauthenticate ? undefined : caught
              return undefined
            }
          },
        }, $cwa.auth.user),
      })
    }
    else {
      failure = error
    }
  }
  if (url) {
    ssoNavigation.assign(url)
    return
  }
  if (reauthenticate) {
    await stepUp.reauthenticate(step)
  }
  busy.value = undefined
  if (isSsoProviderUnavailable(failure)) {
    toast.show({ tone: 'error', title: ssoLinkError('provider_error', row.name) })
  }
  else if (failure) {
    toast.show({ tone: 'error', title: `Your ${row.name} account wasn't linked.`, description: twoFactorRefusal(failure).message })
  }
}

async function unlink(row: Row) {
  busy.value = row.id
  const step = linkStep(row, 'Remove')
  if (!await stepUp.ready(step)) {
    busy.value = undefined
    return
  }
  let removed = false
  let failure: unknown
  let reauthenticate = false
  await confirm({
    title: `Remove your ${row.name} account?`,
    lines: [
      { text: `You can't sign in with ${row.name} any more.`, emphasis: 'strong' },
      { text: 'We email you to say it was removed.' },
    ],
    keep: 'Keep it',
    go: 'Remove',
    tone: 'danger',
    password: stepUpPassword($cwa, {
      submit: async (password: string, code?: CwaConfirmFactor) => {
        try {
          await unlinkSsoIdentity($cwa, row.id, proofOf(password, code))
          removed = true
          return undefined
        }
        catch (caught) {
          const refused = stepUpRefusal(caught, code ? 'code' : 'password')
          if (refused) {
            return refused
          }
          reauthenticate = needsSsoReauthentication(caught)
          failure = reauthenticate ? undefined : caught
          return undefined
        }
      },
    }, $cwa.auth.user),
  })
  if (removed) {
    announce(`${row.name} account removed`)
    toast.show({ tone: 'success', title: `${row.name} account removed` })
  }
  else if (reauthenticate) {
    await stepUp.reauthenticate(step)
  }
  else if (failure && (failure as { statusCode?: number }).statusCode !== 404) {
    toast.show({
      tone: 'error',
      title: `Your ${row.name} account wasn't removed.`,
      description: isLastWayToSignIn(failure) ? `${row.name} is the only way left to sign in to your account. Link another account first.` : twoFactorRefusal(failure).message,
    })
  }
  if (removed || failure) {
    await loadIdentities()
  }
  busy.value = undefined
}
</script>

<template>
  <CwaUiFormSection
    v-if="providers.length"
    title="Linked accounts"
    :description="`Sign in with ${names} instead of your password.`"
    data-testid="linked-accounts"
  >
    <CwaUiAlert
      v-if="loadFailed && !identities"
      tone="danger"
      title="Your linked accounts couldn't be loaded."
      data-testid="linked-accounts-load-error"
    >
      <template #actions>
        <CwaUiButton
          label="Try again"
          @click="loadIdentities"
        />
      </template>
    </CwaUiAlert>
    <ul
      v-else-if="identities"
      aria-label="Your linked accounts"
      class="cwa:m-0 cwa:list-none cwa:p-0"
    >
      <OrphanRow
        v-for="row in rows"
        :key="row.id"
        :data-sso-row="row.id"
      >
        <span class="cwa:flex cwa:items-center cwa:gap-2 cwa:text-control cwa:font-semibold cwa:text-fg">
          <ProviderLogo
            :preset="row.preset"
            class="cwa:size-4 cwa:shrink-0"
          />
          {{ row.name }}
        </span>
        <template v-if="row.identity">
          <bdi
            v-if="row.identity.email"
            class="cwa:text-helper cwa:text-fg-secondary cwa:wrap-anywhere"
          >{{ row.identity.email }}</bdi>
          <span class="cwa:text-helper cwa:text-fg-muted">Linked {{ formatDateTime(row.identity.linkedAt) }}</span>
          <span class="cwa:text-helper cwa:text-fg-muted">{{ row.identity.lastUsedAt ? `Last used ${formatDateTime(row.identity.lastUsedAt)}` : 'Never used to sign in' }}</span>
          <span
            v-if="row.identity.needsRelink"
            class="cwa:text-helper cwa:text-fg-secondary"
            data-sso-relink
          >Link it again to keep signing in with {{ row.name }}.</span>
        </template>
        <span
          v-else
          class="cwa:text-helper cwa:text-fg-muted"
        >Not linked</span>
        <template #actions>
          <CwaUiButton
            v-if="row.identity && !row.identity.needsRelink"
            tone="danger"
            label="Remove"
            :aria-label="`Remove your ${row.name} account`"
            :loading="busy === row.id"
            data-sso-unlink
            @click="unlink(row)"
          />
          <CwaUiButton
            v-else
            :label="row.identity ? 'Link again' : 'Link'"
            :aria-label="row.identity ? `Link your ${row.name} account again` : `Link your ${row.name} account`"
            :loading="busy === row.id"
            data-sso-link
            @click="link(row)"
          />
        </template>
      </OrphanRow>
    </ul>
    <p
      role="status"
      aria-live="polite"
      class="cwa:sr-only"
    >
      {{ message }}
    </p>
  </CwaUiFormSection>
</template>
