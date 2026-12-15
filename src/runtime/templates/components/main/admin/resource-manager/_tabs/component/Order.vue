<!-- The manager bar's Order tab: a component's place in its group. -->
<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useCwaResourceManagerTab } from '#cwa/composables/public/cwa-resource-manager-tab'
import { DEFAULT_TAB_ORDER } from '#cwa/admin/manager-tabs-resolver'
import { CwaResourceTypes } from '#cwa/resources/resource-utils'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import CwaUiManagerTab from '#cwa/templates/components/ui/ManagerTab.vue'
import CwaUiNumber from '#cwa/templates/components/ui/Number.vue'
import { publishBlocked } from '#cwa/admin/saving/publish-permission'

const { exposeMeta, $cwa } = useCwaResourceManagerTab({
  name: 'Order',
  order: DEFAULT_TAB_ORDER,
})

defineExpose(exposeMeta)

const stack = $cwa.admin.resourceStackManager
const positionIri = stack.getClosestStackItemByType(CwaResourceTypes.COMPONENT_POSITION)
const groupIri = stack.getClosestStackItemByType(CwaResourceTypes.COMPONENT_GROUP)

const blocked = computed(() => publishBlocked($cwa))

const positions = computed(() => groupIri ? $cwa.resources.getOrderedPositionsForGroup(groupIri)?.length ?? 0 : 0)

const orderValue = computed<number | null | undefined>({
  get() {
    if (!positionIri) {
      return 0
    }
    return $cwa.resources.getPositionSortDisplayNumber(positionIri) || 0
  },
  set(newValue) {
    if (!positionIri || typeof newValue !== 'number') {
      return
    }
    $cwa.admin.eventBus.emit('reorder', {
      positionIri,
      location: newValue,
    })
  },
})

const syncing = computed(() => !!positionIri && $cwa.resources.getResource(positionIri).value?.data?._metadata?.sortDisplayNumber !== undefined)
const savedAt = ref<number>()

const failed = computed(() => !!groupIri && $cwa.componentGroupReorders.failed(groupIri))

watch(syncing, (isSyncing, wasSyncing) => {
  if (wasSyncing && !isSyncing && !failed.value) {
    savedAt.value = Date.now()
  }
})

const orderModel: ResourceModelField<number> = {
  model: orderValue,
  remoteChange: { value: undefined },
  state: computed<CwaFieldState>(() => {
    if (syncing.value) {
      return { status: 'saving', waiting: false, slow: false }
    }
    if (failed.value) {
      return { status: 'error', waiting: false, slow: false, error: { kind: 'server', message: 'The new order couldn’t be saved.' } }
    }
    return savedAt.value ? { status: 'saved', waiting: false, slow: false, savedAt: savedAt.value } : { status: 'idle', waiting: false, slow: false }
  }),
  retry: async () => {
    groupIri && $cwa.componentGroupReorders.retry(groupIri)
  },
  reset: async () => {
    groupIri && $cwa.componentGroupReorders.dismiss(groupIri)
  },
}
</script>

<template>
  <CwaUiManagerTab>
    <CwaUiNumber
      :model="orderModel"
      label="Position"
      info="Its place in this group, from the top. With a mouse, you can also hover over a component on the page and drag its handle."
      width="sm"
      :min="1"
      :max="Math.max(positions, 1)"
      noun="position"
      :disabled="!!blocked"
      :disabled-reason="blocked"
      decrement-label="Move up"
      increment-label="Move down"
      min-reason="Already first in this group"
      max-reason="Already last in this group"
    />
  </CwaUiManagerTab>
</template>
