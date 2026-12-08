<template>
  <CwaUiDialog
    v-if="localResourceData || isLoading || loadFailed"
    placement="right"
    :title="localResourceData?.name ?? 'Delivery method'"
    :loading="isLoading"
    :load-failed="loadFailed"
    noun="delivery method"
    @close="$emit('close')"
    @retry="loadResource()"
  >
    <CwaAdminResourceId :iri="localResourceData?.['@id']" />
  </CwaUiDialog>
</template>

<script setup lang="ts">
import { useCwaAdminItem } from '#imports'

const emit = defineEmits<{ close: [], reload: [] }>()

const { localResourceData, isLoading, loadFailed, loadResource } = useCwaAdminItem({
  createEndpoint: '/fixture/delivery_methods',
  emit,
  resourceType: 'DeliveryMethod',
  defaultResource: () => ({}),
})
</script>
