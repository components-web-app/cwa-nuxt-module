<script setup lang="ts">
import { nextTick, onMounted, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { FetchError } from 'ofetch'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiInput from '#cwa/templates/components/ui/Input.vue'
import CopyButton from '#cwa/templates/components/core/ui/CopyButton.vue'
import OrphanRow from './OrphanRow.vue'
import { createAnnouncer } from '#cwa/templates/components/core/ui/field-context'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { addAllowedHost, disconnectAssistant, isConnectedAt, readAssistantConnections, removeAllowedHost } from '#cwa/api/assistant-connections'
import type { AssistantAllowedHost, AssistantConnection, AssistantConnections } from '#cwa/api/assistant-connections'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { formatDateTime } from '#cwa/resources/date-time-input'

const available = defineModel<boolean>('available')

const $cwa = useCwa()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const { message, announce } = createAnnouncer()
provide(announceKey, announce)

const assistants = shallowRef<AssistantConnections>()
const loading = ref(false)
const removing = ref<string>()
const host = ref('')
const hostError = ref<string>()
const adding = ref(false)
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
    title: `Disconnect “${connection.clientName}”?`,
    description: 'It can no longer read or change this site. You can connect it again later.',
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
  const names = assistants.value!.connections.filter(connection => isConnectedAt(connection, removed)).map(({ clientName }) => `“${clientName}”`)
  if (!await confirm({
    title: `Remove ${removed}?`,
    description: names.length ? `This disconnects ${names.join(', ')} at once.` : 'No assistant is connected from there.',
    go: 'Remove',
    tone: 'danger',
  })) {
    return
  }
  if (!await remove(iri, () => removeAllowedHost($cwa, iri), { title: `${removed} wasn't removed.`, description: 'Assistants there can still connect. Try again.' })) {
    return
  }
  const { connections, allowedHosts } = assistants.value!
  await showChange({ ...assistants.value!, connections: connections.filter(connection => !isConnectedAt(connection, removed)), allowedHosts: allowedHosts.filter(other => other['@id'] !== iri) })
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
      <CwaUiFormSection title="Connected assistants">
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
              <bdi
                v-if="connection.clientHost"
                class="cwa:text-helper cwa:text-fg-secondary cwa:wrap-anywhere"
              >{{ connection.clientHost }}</bdi>
              <span class="cwa:text-helper cwa:text-fg-muted">Connected {{ formatDateTime(connection.createdAt) }}</span>
              <span class="cwa:text-helper cwa:text-fg-muted">{{ connection.lastUsedAt ? `Last used ${formatDateTime(connection.lastUsedAt)}` : 'Never used' }}</span>
              <template #actions>
                <CwaUiButton
                  tone="danger"
                  label="Disconnect"
                  :aria-label="`Disconnect ${connection.clientName}`"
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
        description="Only assistants at these addresses can ask to connect to your account."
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
    <p
      role="status"
      class="cwa:sr-only"
    >
      {{ message }}
    </p>
  </div>
</template>
