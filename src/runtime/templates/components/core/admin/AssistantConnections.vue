<!-- My profile's list of connected assistants: add a host, remove one, switch live changes. -->
<script setup lang="ts">
import LiveRegion from '#cwa/templates/components/core/ui/LiveRegion.vue'
import { computed, nextTick, onMounted, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CwaUiToggle from '#cwa/templates/components/ui/Toggle.vue'
import { PUBLISH_REASON, publishBlocked } from '#cwa/admin/publish-permission'
import CopyButton from '#cwa/templates/components/core/ui/CopyButton.vue'
import OrphanRow from './OrphanRow.vue'
import { createAnnouncer } from '#cwa/templates/components/core/ui/field-context'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { stepUpPassword } from '#cwa/api/auth/two-factor'
import type { TwoFactorChecked } from '#cwa/api/auth/two-factor'
import type { CwaConfirmFactor } from '#cwa/types/confirm'
import { addAllowedHost, disconnectAssistant, LIVE_CHANGES_PERMISSION, liveChangesConfirm, liveChangesRefusal, readAssistantConnections, removeAllowedHost, setAssistantLiveChanges } from '#cwa/api/auth/assistant-connections'
import type { AssistantAllowedHost, AssistantConnection, AssistantConnections } from '#cwa/api/auth/assistant-connections'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { useSsoStepUp } from '#cwa/composables/sso-step-up'
import { needsSsoReauthentication } from '#cwa/api/auth/sso'
import { formatDateTime } from '#cwa/resources/date-time-input'

const available = defineModel<boolean>('available')

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const ssoStepUp = useSsoStepUp()
const { message, announce } = createAnnouncer()
provide(announceKey, announce)

const assistants = shallowRef<AssistantConnections>()
const loading = ref(false)
const removing = ref<string>()
const host = ref('')
const hostError = ref<string>()
const adding = ref(false)
const switching = ref<string>()
const cannotPublish = ref(false)
const publishReason = computed(() => publishBlocked($cwa) ?? (cannotPublish.value ? PUBLISH_REASON : undefined))
const hostList = useTemplateRef<HTMLElement>('hostList')
const list = useTemplateRef<HTMLElement>('list')

async function load() {
  loading.value = true
  try {
    assistants.value = await readAssistantConnections($cwa)
    available.value = true
  }
  catch (error) {
    available.value = ![403, 404].includes((error as FetchError).statusCode ?? 0)
  }
  finally {
    loading.value = false
  }
}

async function showChange(changed: AssistantConnections) {
  assistants.value = await readAssistantConnections($cwa).catch(() => changed)
}

async function remove(iri: string, request: () => Promise<void>, failure: { title: string, description: string }) {
  removing.value = iri
  try {
    await request()
    return true
  }
  catch (error) {
    if ((error as FetchError).statusCode === 404) {
      return true
    }
    toast.show({ tone: 'error', ...failure })
    return false
  }
  finally {
    removing.value = undefined
  }
}

async function disconnect(connection: AssistantConnection) {
  const iri = connection['@id']
  if (removing.value || !await confirm({
    title: `Disconnect “${connection.clientName}” at ${connection.redirectHost}?`,
    description: 'It can no longer read or change this site. You can connect it again later.',
    keep: 'Keep it connected',
    go: 'Disconnect',
    tone: 'danger',
  })) {
    return
  }
  if (!await remove(iri, () => disconnectAssistant($cwa, connection), { title: `“${connection.clientName}” wasn't disconnected.`, description: 'It can still use this site. Try again.' })) {
    return
  }
  await showChange({ ...assistants.value!, connections: assistants.value!.connections.filter(other => other['@id'] !== iri) })
  announce(`${connection.clientName} disconnected`)
  await nextTick()
  list.value?.focus()
}

async function removeHost({ '@id': iri, 'host': removed }: AssistantAllowedHost) {
  if (!iri || removing.value) {
    return
  }
  const names = assistants.value!.connections.filter(({ redirectHost }) => redirectHost === removed).map(({ clientName }) => `“${clientName}”`)
  if (!await confirm({
    title: `Remove ${removed}?`,
    description: names.length ? `This disconnects ${names.join(', ')} at once.` : 'No assistant is connected from there.',
    keep: 'Keep this address',
    go: 'Remove',
    tone: 'danger',
  })) {
    return
  }
  if (!await remove(iri, () => removeAllowedHost($cwa, iri), { title: `${removed} wasn't removed.`, description: 'Assistants there can still connect. Try again.' })) {
    return
  }
  const { connections, allowedHosts } = assistants.value!
  await showChange({ ...assistants.value!, connections: connections.filter(({ redirectHost }) => redirectHost !== removed), allowedHosts: allowedHosts.filter(other => other['@id'] !== iri) })
  announce(`${removed} removed`)
  await nextTick()
  hostList.value?.focus()
}

async function addHost() {
  const typed = host.value.trim()
  if (!typed || adding.value) {
    return
  }
  adding.value = true
  try {
    const added = await addAllowedHost($cwa, { host: typed, csrfToken: assistants.value!.csrfToken })
    await showChange({ ...assistants.value!, allowedHosts: [...assistants.value!.allowedHosts, added] })
    host.value = ''
    announce(`${added.host} added`)
  }
  catch (error) {
    const { statusCode, data } = error as FetchError
    if (statusCode === 422) {
      hostError.value = data?.violations?.find((violation: { propertyPath?: string }) => violation.propertyPath === 'host')?.message || 'Enter a host, such as assistant.example.'
      return
    }
    statusCode === 403 && await showChange(assistants.value!)
    toast.show({ tone: 'error', title: `${typed} wasn't added.`, description: statusCode === 403 ? 'Check that you\'re still signed in as yourself, then try again.' : 'Check your connection, then try again.' })
  }
  finally {
    adding.value = false
  }
}

function showConnection(changed: AssistantConnection) {
  assistants.value = { ...assistants.value!, connections: assistants.value!.connections.map(other => other['@id'] === changed['@id'] ? changed : other) }
}

let signInAgain = false

async function patchLive(connection: AssistantConnection, liveChanges: boolean, password?: string, twoFactorCode?: CwaConfirmFactor) {
  const change = password === undefined ? { csrfToken: assistants.value!.csrfToken, liveChanges } : { csrfToken: assistants.value!.csrfToken, liveChanges, password, ...(twoFactorCode === undefined ? {} : { twoFactorCode }) }
  switching.value = connection['@id']
  try {
    const changed = await setAssistantLiveChanges($cwa, connection, change)
    showConnection(changed)
    announce(`Live changes ${changed.liveChanges ? 'on' : 'off'} for ${connection.clientName}`)
    return undefined
  }
  catch (error) {
    if (liveChanges && needsSsoReauthentication(error)) {
      signInAgain = true
      return undefined
    }
    const refusal = liveChangesOnly(error, liveChanges, twoFactorCode ? 'code' : 'password')
    if (refusal && 'password' in refusal) {
      return refusal.password
    }
    if (refusal && 'twoFactor' in refusal) {
      return refusal
    }
    const title = `Live changes weren't turned ${liveChanges ? 'on' : 'off'} for “${connection.clientName}”.`
    if (refusal && 'cannotPublish' in refusal) {
      cannotPublish.value = true
      toast.show({ tone: 'error', title, description: 'Your account can\'t publish, so it can\'t give an assistant live changes.' })
      return undefined
    }
    const { statusCode } = error as FetchError
    const reread = !!refusal || [403, 404].includes(statusCode ?? 0)
    reread && await showChange(assistants.value!)
    toast.show({
      tone: 'error',
      title,
      description: refusal ? 'Live changes aren\'t available on this site.' : statusCode === 403 ? 'Check that you\'re still signed in as yourself, then try again.' : reread ? 'It may have been disconnected.' : 'Check your connection, then try again.',
    })
    return undefined
  }
  finally {
    switching.value = undefined
  }
}

function liveChangesOnly(error: unknown, liveChanges: boolean, checked: TwoFactorChecked) {
  return liveChanges ? liveChangesRefusal(error, checked) : undefined
}

async function switchLive(connection: AssistantConnection, on: boolean) {
  if (switching.value) {
    return
  }
  if (!on) {
    await patchLive(connection, false)
    return
  }
  const step = { button: 'Live changes', beside: `“${connection.clientName}”`, hash: '#assistants' }
  if (!await ssoStepUp.ready(step)) {
    return
  }
  signInAgain = false
  await confirm({
    ...liveChangesConfirm(`“${connection.clientName}” at ${connection.redirectHost}`),
    password: stepUpPassword($cwa, { submit: (password, code) => patchLive(connection, true, password, code) }, $cwa.auth.user),
  })
  if (signInAgain) {
    signInAgain = false
    await ssoStepUp.reauthenticate(step)
  }
}

watch(host, () => {
  hostError.value = undefined
})

onMounted(load)
</script>

<template>
  <div data-testid="assistant-connections">
    <CwaUiAlert
      v-if="!assistants && available"
      tone="danger"
      title="Your assistants couldn't be loaded."
      data-testid="assistants-load-error"
    >
      <p class="cwa:m-0">
        Check your connection, then try again.
      </p>
      <template #actions>
        <CwaUiButton
          label="Try again"
          :loading="loading"
          data-testid="assistants-reload"
          @click="load"
        />
      </template>
    </CwaUiAlert>
    <template v-else-if="assistants">
      <CwaUiFormSection
        title="Connect an assistant"
        description="Add this address to your AI assistant as a custom connector (MCP server). It then asks you to allow it."
      >
        <div class="cwa:flex cwa:min-w-0 cwa:items-center cwa:gap-1">
          <span
            class="cwa:min-w-0 cwa:break-all cwa:font-mono cwa:text-control cwa:text-fg"
            data-testid="assistant-endpoint"
          >{{ assistants.endpoint }}</span>
          <CopyButton
            :text="assistants.endpoint"
            label="Copy address"
            copied="Address copied"
            failed="The address couldn't be copied"
          />
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        title="Connected assistants"
        :description="assistants.liveChangesOffered ? 'With live changes on, an assistant can also publish, schedule, make hidden pages live, move, reorder and add components on live pages, and edit components that have no draft, with nobody checking first. It can never delete anything.' : undefined"
      >
        <div
          ref="list"
          tabindex="-1"
          class="cwa:outline-1 cwa:outline-transparent"
        >
          <p
            v-if="!assistants.connections.length"
            class="cwa:m-0 cwa:text-control cwa:text-fg-muted"
            data-testid="assistants-empty"
          >
            No assistants are connected.
          </p>
          <ul
            v-else
            class="cwa:m-0 cwa:list-none cwa:p-0"
          >
            <OrphanRow
              v-for="connection in assistants.connections"
              :key="connection['@id']"
              data-testid="assistant-row"
            >
              <bdi class="cwa:text-control cwa:font-semibold cwa:text-fg cwa:wrap-anywhere">{{ connection.clientName }}</bdi>
              <bdi class="cwa:text-helper cwa:text-fg-secondary cwa:wrap-anywhere">{{ connection.redirectHost }}</bdi>
              <span class="cwa:text-helper cwa:text-fg-muted">Connected {{ formatDateTime(connection.createdAt) }}</span>
              <span class="cwa:text-helper cwa:text-fg-muted">{{ connection.lastUsedAt ? `Last used ${formatDateTime(connection.lastUsedAt)}` : 'Never used' }}</span>
              <span v-if="connection.permissions.includes(LIVE_CHANGES_PERMISSION)">
                <CwaUiBadge tone="warning">Can make live changes</CwaUiBadge>
              </span>
              <template #actions>
                <div
                  v-if="assistants.liveChangesOffered || connection.liveChanges"
                  class="cwa:flex cwa:items-center cwa:gap-2"
                >
                  <span
                    aria-hidden="true"
                    class="cwa:text-label cwa:text-fg-muted"
                  >Live changes</span>
                  <CwaUiToggle
                    :label="`Live changes for ${connection.clientName} at ${connection.redirectHost}`"
                    label-hidden
                    :model-value="connection.liveChanges"
                    :disabled="switching === connection['@id'] || (!!publishReason && !connection.liveChanges)"
                    :disabled-reason="connection.liveChanges ? undefined : publishReason"
                    @update:model-value="switchLive(connection, !!$event)"
                  />
                </div>
                <CwaUiButton
                  tone="danger"
                  label="Disconnect"
                  :aria-label="`Disconnect ${connection.clientName} at ${connection.redirectHost}`"
                  :loading="removing === connection['@id']"
                  @click="disconnect(connection)"
                />
              </template>
            </OrphanRow>
          </ul>
        </div>
      </CwaUiFormSection>
      <CwaUiFormSection
        title="Allowed assistants"
        description="Only assistants at these addresses, and apps on your own computer, can ask to connect to your account."
      >
        <ul
          ref="hostList"
          tabindex="-1"
          aria-label="Allowed assistants"
          class="cwa:m-0 cwa:list-none cwa:p-0 cwa:outline-1 cwa:outline-transparent"
        >
          <OrphanRow
            v-for="allowed in assistants.allowedHosts"
            :key="allowed.host"
            data-testid="allowed-host"
          >
            <span class="cwa:text-control cwa:text-fg cwa:wrap-anywhere">{{ allowed.host }}</span>
            <template #actions>
              <CwaUiBadge v-if="allowed.builtIn">
                Built in
              </CwaUiBadge>
              <CwaUiButton
                v-else
                tone="danger"
                label="Remove"
                :aria-label="`Remove ${allowed.host}`"
                :loading="removing === allowed['@id']"
                @click="removeHost(allowed)"
              />
            </template>
          </OrphanRow>
        </ul>
        <form
          class="cwa:grid cwa:grid-cols-1 cwa:gap-y-stack"
          @submit.prevent="addHost"
        >
          <CwaUiInput
            v-model="host"
            label="Add an address"
            placeholder="assistant.example"
            width="full"
            autocomplete="off"
            :invalid="hostError"
          />
          <p class="cwa:m-0 cwa:text-helper cwa:text-fg-secondary">
            Only add an address you trust. Once you allow them, assistants there can read your content and make drafts.
          </p>
          <div>
            <CwaUiButton
              type="submit"
              label="Add"
              :loading="adding"
              :disabled="!host.trim()"
              disabled-reason="Enter an address first."
              data-testid="add-allowed-host"
            />
          </div>
        </form>
      </CwaUiFormSection>
    </template>
    <LiveRegion :message="message" />
  </div>
</template>
