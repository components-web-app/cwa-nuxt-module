<!-- One security log entry's detail: who, what, the target, the result and the browser. -->
<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import CwaUiDialog from '#cwa/templates/components/ui/Dialog.vue'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CopyableText from './CopyableText.vue'
import type { AuditLogEntry } from '#cwa/api/reports/audit-log'
import { actedByAssistant, browserName, entryActor, entryAssistantName, entryImpersonator, entryProvider, entryReason, entryResult, eventWords, isUnknownUsername, targetName, targetTypeWords } from '#cwa/admin/settings/audit-log-values'
import { isDeletedUser } from '#cwa/admin/settings/log-words'
import { formatDateTime } from '#cwa/resources/date-time-input'

const { entry } = defineProps<{
  entry: AuditLogEntry
}>()

const emit = defineEmits<{
  close: []
  filter: [filter: { actor: string } | { target: string }]
}>()

const linkLook = 'cwa:text-label cwa:text-accent-fg cwa:underline cwa:underline-offset-2 cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2 cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg'

const title = computed(() => eventWords(entry))
const person = computed(() => entryActor(entry))
const assistantName = computed(() => entryAssistantName(entry))
const result = computed(() => entryResult(entry))
const provider = computed(() => entryProvider(entry))
const reason = computed(() => provider.value ? undefined : entryReason(entry))
const unknownUsername = computed(() => isUnknownUsername(entry))
const targetIri = computed(() => entry.target?.['@id'] || undefined)
const targetLabel = computed(() => targetName(entry))
const browser = computed(() => browserName(entry.userAgent))

const actorPseudonym = computed(() => actedByAssistant(entry) || !isDeletedUser(entry.actor?.username) ? undefined : entry.actor!.username!)
const targetPseudonym = computed(() => entry.target?.type === 'User' && isDeletedUser(entry.target.label) ? entry.target.label! : undefined)
const impersonator = computed(() => entryImpersonator(entry))
const impersonatorPseudonym = computed(() => isDeletedUser(entry.impersonatedBy?.label) ? entry.impersonatedBy!.label! : undefined)

function userLink(iri: string | null | undefined): RouteLocationRaw | undefined {
  return iri ? { name: '_cwa-users-user-iri', params: { iri } } : undefined
}

const targetLink = computed(() => entry.target?.type === 'User' && entry.event !== 'user_deleted' && !targetPseudonym.value ? userLink(targetIri.value) : undefined)
const impersonatorLink = computed(() => impersonatorPseudonym.value ? undefined : userLink(entry.impersonatedBy?.['@id']))
</script>

<template>
  <CwaUiDialog
    :title="title"
    placement="right"
    @close="emit('close')"
  >
    <dl
      class="cwa:m-0 cwa:grid cwa:grid-cols-[auto_minmax(0,1fr)] cwa:gap-x-6 cwa:gap-y-stack cwa:text-control"
      data-testid="security-entry-details"
    >
      <dt class="cwa:text-label cwa:text-fg">
        When
      </dt>
      <dd class="cwa:m-0 cwa:text-fg-secondary">
        {{ formatDateTime(entry.createdAt) }}
      </dd>
      <dt class="cwa:text-label cwa:text-fg">
        Result
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-fg-secondary"
        data-testid="security-entry-result"
      >
        <CwaUiBadge
          v-if="result === 'failure'"
          tone="danger"
          dot
        >
          Failed
        </CwaUiBadge>
        <span v-else-if="result === 'neutral'">Not renewed</span>
        <span v-else>Success</span>
        <span v-if="reason">{{ reason }}</span>
      </dd>
      <template v-if="provider">
        <dt class="cwa:text-label cwa:text-fg">
          Provider
        </dt>
        <dd
          class="cwa:m-0 cwa:text-fg-secondary"
          data-testid="security-entry-provider"
        >
          {{ provider }}
        </dd>
      </template>
      <dt class="cwa:text-label cwa:text-fg">
        By
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-fg-secondary"
        data-testid="security-entry-person"
      >
        <bdi class="cwa:wrap-anywhere">{{ person }}</bdi>
        <CwaUiBadge
          v-if="actedByAssistant(entry)"
          tone="warning"
          data-testid="security-entry-assistant"
        >
          Assistant
        </CwaUiBadge>
        <CwaUiButton
          v-if="entry.actor?.['@id']"
          size="sm"
          variant="ghost"
          label="Only this person"
          :aria-label="actorPseudonym ? 'Only events by this deleted user' : `Only events by ${entry.actor.username ?? 'this person'}`"
          data-testid="security-filter-actor"
          @click="emit('filter', { actor: entry.actor['@id'] })"
        />
        <span
          v-if="actorPseudonym"
          class="cwa:flex cwa:w-full cwa:min-w-0 cwa:flex-col cwa:items-start cwa:gap-1"
        >
          <CopyableText
            :text="actorPseudonym"
            kind="pseudonym"
            class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
          />
          <span class="cwa:text-helper cwa:text-fg-muted">The same deleted user has this name in every entry, so their events can be matched.</span>
        </span>
      </dd>
      <template v-if="impersonator">
        <dt class="cwa:text-label cwa:text-fg">
          Acting as them
        </dt>
        <dd
          class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col cwa:items-start cwa:gap-1 cwa:text-fg-secondary"
          data-testid="security-entry-impersonator"
        >
          <bdi class="cwa:wrap-anywhere">{{ impersonator }}</bdi>
          <CopyableText
            v-if="impersonatorPseudonym"
            :text="impersonatorPseudonym"
            kind="pseudonym"
            class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
          />
          <NuxtLink
            v-if="impersonatorLink"
            :to="impersonatorLink"
            :class="linkLook"
            data-testid="security-entry-open-impersonator"
          >Open this user</NuxtLink>
        </dd>
      </template>
      <template v-if="assistantName">
        <dt class="cwa:text-label cwa:text-fg">
          Assistant
        </dt>
        <dd
          class="cwa:m-0 cwa:text-fg-secondary"
          data-testid="security-entry-assistant-name"
        >
          <bdi class="cwa:wrap-anywhere">{{ assistantName }}</bdi>
        </dd>
      </template>
      <template v-if="unknownUsername">
        <dt class="cwa:text-label cwa:text-fg">
          Username
        </dt>
        <dd
          class="cwa:m-0 cwa:text-fg-secondary"
          data-testid="security-entry-unknown-username"
        >
          Unknown username
        </dd>
        <dt class="cwa:text-label cwa:text-fg">
          Fingerprint
        </dt>
        <dd
          class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col cwa:items-start cwa:gap-1 cwa:text-fg-secondary"
          data-testid="security-entry-fingerprint"
        >
          <CopyableText
            :text="entry.attemptFingerprint!"
            kind="fingerprint"
            class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
          />
          <span class="cwa:text-helper cwa:text-fg-muted">The same name tried again has the same fingerprint, so repeated attempts can be matched.</span>
        </dd>
      </template>
      <template v-else-if="targetIri">
        <dt class="cwa:text-label cwa:text-fg">
          {{ targetTypeWords(entry.target?.type) }}
        </dt>
        <dd
          class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col cwa:items-start cwa:gap-1 cwa:text-fg-secondary"
          data-testid="security-entry-target"
        >
          <bdi
            v-if="targetLabel"
            class="cwa:text-fg cwa:wrap-anywhere"
          >{{ targetLabel }}</bdi>
          <CopyableText
            v-if="targetPseudonym"
            :text="targetPseudonym"
            kind="pseudonym"
            class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
          />
          <CopyableText
            :text="targetIri"
            class="cwa:min-w-0 cwa:font-mono cwa:text-helper cwa:wrap-anywhere"
          />
          <span class="cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2">
            <NuxtLink
              v-if="targetLink"
              :to="targetLink"
              :class="linkLook"
              data-testid="security-entry-open-user"
            >Open this user</NuxtLink>
            <CwaUiButton
              size="sm"
              variant="ghost"
              label="Only this item"
              data-testid="security-filter-target"
              @click="emit('filter', { target: targetIri })"
            />
          </span>
        </dd>
      </template>
      <dt class="cwa:text-label cwa:text-fg">
        IP address
      </dt>
      <dd
        class="cwa:m-0 cwa:text-fg-secondary"
        data-testid="security-entry-address"
      >
        <span
          v-if="entry.clientAddress"
          class="cwa:font-mono cwa:wrap-anywhere"
        >{{ entry.clientAddress }}</span>
        <span v-else>None kept</span>
      </dd>
      <dt class="cwa:text-label cwa:text-fg">
        Browser
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col cwa:gap-1 cwa:text-fg-secondary"
        data-testid="security-entry-browser"
      >
        <span>{{ browser ?? 'None recorded' }}</span>
        <span
          v-if="entry.userAgent && browser !== entry.userAgent"
          class="cwa:font-mono cwa:text-helper cwa:text-fg-muted cwa:wrap-anywhere"
          data-testid="security-entry-user-agent"
        >{{ entry.userAgent }}</span>
      </dd>
    </dl>
  </CwaUiDialog>
</template>
