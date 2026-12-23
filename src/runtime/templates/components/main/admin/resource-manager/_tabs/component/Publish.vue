<!-- The manager bar's Publish tab: the published or draft version and scheduling. -->
<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useCwaResourceManagerTab } from '#cwa/composables/cwa-resource-manager-tab'
import { DEFAULT_TAB_ORDER } from '#cwa/admin/manager-tabs-resolver'
import { usePublishState } from '#cwa/admin/saving/publish-state'
import { componentBlocked, publishBlocked } from '#cwa/admin/publish-permission'
import DatePicker from '#cwa/templates/components/ui/DatePicker.vue'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import CwaUiManagerRowDivider from '#cwa/templates/components/ui/ManagerRowDivider.vue'
import CwaUiToggle from '#cwa/templates/components/ui/Toggle.vue'
import CwaReveal from '#cwa/templates/components/core/ui/Reveal.vue'
import { realtimeView } from '#cwa/resources/realtime-view'
import { otherVersionNote } from '#cwa/admin/realtime/other-version'

const { exposeMeta, $cwa, iri } = useCwaResourceManagerTab({
  name: 'Publish',
  order: DEFAULT_TAB_ORDER,
})

const { published: publishableState, scheduling, scheduleValue } = usePublishState($cwa, iri)

const cannotPublish = computed(() => !!publishBlocked($cwa))
const blocked = computed(() => componentBlocked($cwa))

const editLiveVersion = ref<boolean>(!cannotPublish.value && (publishableState.value || false))

const alternateIri = computed(() => {
  if (!iri.value) {
    return
  }
  if (publishableState.value) {
    return $cwa.resources.findDraftComponentIri(iri.value).value
  }
  return $cwa.resources.findPublishedComponentIri(iri.value).value
})

const { view } = realtimeView($cwa)
const otherVersion = computed(() => {
  const on = iri.value
  const peers = alternateIri.value && on && view.value ? view.value.inOtherVersion(on) : []
  const text = peers.length ? otherVersionNote(peers, publishableState.value ? 'draft' : 'published') : undefined
  return text ? { text, colour: peers[0]!.colour } : undefined
})

// todo: selecting the live version when toggled, not highlighting... why?
// todo: resetting forcePublishedVersion if the next selected item is not one of the 2 draft.published resources
watch(editLiveVersion, (isEditLive) => {
  $cwa.admin.resourceStackManager.forcePublishedVersion.value = isEditLive
})
watch(iri, () => {
  editLiveVersion.value = !cannotPublish.value && (publishableState.value || false)
})

const minSchedule = new Date().toISOString()

defineExpose(exposeMeta)
</script>

<template>
  <CwaUiManagerTab>
    <CwaUiToggle
      v-if="alternateIri"
      v-model="editLiveVersion"
      label="Edit published version"
      info="Changes to the published version go live immediately."
      :description="otherVersion?.text"
      :disabled="!!blocked"
      :disabled-reason="blocked"
    />
    <span
      v-if="alternateIri && otherVersion"
      data-testid="other-version-note"
      aria-hidden="true"
      :title="otherVersion.text"
      class="cwa:flex cwa:min-w-0 cwa:max-w-60 cwa:shrink-0 cwa:items-center cwa:gap-1.5 cwa:whitespace-nowrap cwa:text-label cwa:text-fg-muted cwa:truncate"
    ><span
      data-testid="other-version-dot"
      class="cwa:size-2 cwa:shrink-0"
      :style="{ backgroundColor: otherVersion.colour }"
    /><span class="cwa:truncate">{{ otherVersion.text }}</span></span>
    <CwaUiManagerRowDivider v-if="alternateIri && publishableState === false" />
    <template v-if="publishableState === false">
      <CwaUiToggle
        v-model="scheduling"
        data-schedule-toggle
        label="Schedule"
        :disabled="!!blocked"
        :disabled-reason="blocked"
      />
      <CwaReveal :when="scheduling">
        <DatePicker
          v-model="scheduleValue"
          :min="minSchedule"
          label="Go live"
          :disabled="!!blocked"
          :disabled-reason="blocked"
        />
      </CwaReveal>
    </template>
    <span
      v-else-if="publishableState && !alternateIri"
      class="cwa:whitespace-nowrap cwa:text-label cwa:text-fg-muted"
    >Live. There is no draft to publish.</span>
  </CwaUiManagerTab>
</template>
