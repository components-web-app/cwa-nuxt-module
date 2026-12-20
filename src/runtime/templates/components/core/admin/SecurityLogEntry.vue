<!-- An open security log line's detail: who, what, the target, the result and the browser, with ways to narrow the log to them. -->
<script setup lang="ts">
import { focusRing } from '#cwa/templates/components/core/ui/focus-ring'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import CwaUiBadge from '#cwa/templates/components/ui/Badge.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CopyButton from '#cwa/templates/components/core/ui/CopyButton.vue'
import CopyableText from './CopyableText.vue'
import SecurityLogNarrow from './SecurityLogNarrow.vue'
import type { AuditField, AuditLogEntry } from '#cwa/api/reports/audit-log'
import { actedByAssistant, browserName, entryActor, entryAssistantName, entryImpersonator, entryProvider, entryReason, entryResult, eventWords, filterValueWords, isUnknownUsername, targetName, targetTypeWords } from '#cwa/admin/settings/audit-log-values'
import { isDeletedUser } from '#cwa/admin/settings/log-words'
import { aroundEntry, rawLine } from '#cwa/admin/settings/audit-log-lines'
import { formatLongDay, formatTime } from '#cwa/resources/date-time-input'

export type SecurityLogNarrowing
  = { how: 'only' | 'hide', field: AuditField, value: string }
    | { after: string, before: string }

const { entries } = defineProps<{
  entries: [AuditLogEntry, ...AuditLogEntry[]]
}>()

const emit = defineEmits<{
  filter: [filter: SecurityLogNarrowing]
}>()

const entry = computed(() => entries[0])
const times = computed(() => entries.map(({ createdAt }) => formatTime(createdAt)))
const lines = computed(() => entries.map(rawLine).join('\n'))

function narrow(how: 'only' | 'hide', field: AuditField, value: string) {
  emit('filter', { how, field, value })
}

const linkLook = `${focusRing} cwa:text-label cwa:text-accent-fg cwa:underline cwa:underline-offset-2`

const title = computed(() => eventWords(entry.value))
const person = computed(() => entryActor(entry.value))
const assistantName = computed(() => entryAssistantName(entry.value))
const result = computed(() => entryResult(entry.value))
const provider = computed(() => entryProvider(entry.value))
const reason = computed(() => provider.value ? undefined : entryReason(entry.value))
const unknownUsername = computed(() => isUnknownUsername(entry.value))
const targetIri = computed(() => entry.value.target?.['@id'] || undefined)
const targetLabel = computed(() => targetName(entry.value))
const browser = computed(() => browserName(entry.value.userAgent))

const actorPseudonym = computed(() => actedByAssistant(entry.value) || !isDeletedUser(entry.value.actor?.username) ? undefined : entry.value.actor!.username!)
const targetPseudonym = computed(() => entry.value.target?.type === 'User' && isDeletedUser(entry.value.target.label) ? entry.value.target.label! : undefined)
const impersonator = computed(() => entryImpersonator(entry.value))
const impersonatorPseudonym = computed(() => isDeletedUser(entry.value.impersonatedBy?.label) ? entry.value.impersonatedBy!.label! : undefined)

function userLink(iri: string | null | undefined): RouteLocationRaw | undefined {
  return iri ? { name: '_cwa-users-user-iri', params: { iri } } : undefined
}

const targetLink = computed(() => entry.value.target?.type === 'User' && entry.value.event !== 'user_deleted' && !targetPseudonym.value ? userLink(targetIri.value) : undefined)
const impersonatorLink = computed(() => impersonatorPseudonym.value ? undefined : userLink(entry.value.impersonatedBy?.['@id']))
</script>

<template>
  <div>
    <dl
      class="cwa:m-0 cwa:grid cwa:items-baseline cwa:grid-cols-[auto_minmax(0,1fr)] cwa:gap-x-6 cwa:gap-y-3 cwa:text-control"
      data-testid="security-entry-details"
    >
      <dt class="cwa:text-label cwa:text-fg">
        When
      </dt>
      <dd
        class="cwa:m-0 cwa:text-fg-secondary"
        data-testid="security-entry-when"
      >
        <template v-if="entries.length > 1">
          {{ entries.length }} times on {{ formatLongDay(entry.createdAt) }}, from {{ times.at(-1) }} to {{ times[0] }}
          <span
            class="cwa:mt-1 cwa:block cwa:font-mono cwa:text-helper cwa:text-fg-muted"
            data-testid="security-entry-times"
          >{{ times.join(', ') }}</span>
        </template>
        <template v-else>
          {{ formatLongDay(entry.createdAt) }}, {{ times[0] }}
        </template>
      </dd>
      <dt class="cwa:text-label cwa:text-fg">
        Event
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-fg-secondary"
        data-testid="security-entry-event"
      >
        {{ title }}
        <SecurityLogNarrow
          v-if="entry.event"
          field="event"
          :name="filterValueWords('event', entry.event)"
          class="cwa:sm:ms-auto"
          @only="narrow('only', 'event', entry.event)"
          @hide="narrow('hide', 'event', entry.event)"
        />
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
        <SecurityLogNarrow
          v-if="entry.actor?.['@id']"
          field="actor"
          :name="actorPseudonym ? 'this deleted user' : entry.actor.username ?? 'this person'"
          class="cwa:sm:ms-auto"
          @only="narrow('only', 'actor', entry.actor['@id'])"
          @hide="narrow('hide', 'actor', entry.actor['@id'])"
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
          <span class="cwa:flex cwa:w-full cwa:flex-wrap cwa:items-center cwa:gap-2">
            <NuxtLink
              v-if="targetLink"
              :to="targetLink"
              :class="linkLook"
              data-testid="security-entry-open-user"
            >Open this user</NuxtLink>
            <SecurityLogNarrow
              v-if="targetIri"
              field="target"
              :name="targetLabel ?? 'this item'"
              :hideable="false"
              class="cwa:sm:ms-auto"
              @only="narrow('only', 'target', targetIri!)"
              @hide="narrow('hide', 'target', targetIri!)"
            />
          </span>
        </dd>
      </template>
      <dt class="cwa:text-label cwa:text-fg">
        IP address
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2 cwa:text-fg-secondary"
        data-testid="security-entry-address"
      >
        <span
          v-if="entry.clientAddress"
          class="cwa:font-mono cwa:wrap-anywhere"
        >{{ entry.clientAddress }}</span>
        <span v-else>None kept</span>
        <SecurityLogNarrow
          v-if="entry.clientAddress"
          field="clientAddress"
          :name="entry.clientAddress"
          class="cwa:sm:ms-auto"
          @only="narrow('only', 'clientAddress', entry.clientAddress)"
          @hide="narrow('hide', 'clientAddress', entry.clientAddress)"
        />
      </dd>
      <dt class="cwa:text-label cwa:text-fg">
        Browser
      </dt>
      <dd
        class="cwa:m-0 cwa:flex cwa:min-w-0 cwa:flex-col cwa:gap-1 cwa:text-fg-secondary"
        data-testid="security-entry-browser"
      >
        <span class="cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2">
          {{ browser ?? 'None recorded' }}
          <SecurityLogNarrow
            v-if="entry.userAgent"
            field="userAgent"
            :name="browser!"
            class="cwa:sm:ms-auto"
            @only="narrow('only', 'userAgent', entry.userAgent)"
            @hide="narrow('hide', 'userAgent', entry.userAgent)"
          />
        </span>
        <span
          v-if="entry.userAgent && browser !== entry.userAgent"
          class="cwa:font-mono cwa:text-helper cwa:text-fg-muted cwa:wrap-anywhere"
          data-testid="security-entry-user-agent"
        >{{ entry.userAgent }}</span>
      </dd>
    </dl>
    <div class="cwa:mt-4 cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-2">
      <CwaUiButton
        size="sm"
        label="Around this time"
        aria-label="Everything within 15 minutes of this"
        data-testid="security-filter-around"
        @click="emit('filter', aroundEntry(entry))"
      />
      <CopyButton
        :text="lines"
        :label="entries.length > 1 ? 'Copy these lines' : 'Copy this line'"
        :copied="entries.length > 1 ? 'Lines copied' : 'Line copied'"
        failed="The text couldn't be copied"
        data-testid="security-copy-line"
      />
    </div>
  </div>
</template>
