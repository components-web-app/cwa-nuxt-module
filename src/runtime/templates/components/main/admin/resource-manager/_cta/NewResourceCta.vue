<!-- The bar's CTA for a component being added: + Add or + Draft, with Add and publish. -->
<script lang="ts" setup>
import { computed, inject, ref } from 'vue'
import { consola } from 'consola'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { useCwa } from '#cwa/composables/public/cwa'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import type { MenuEntry, MenuItem } from '#cwa/templates/components/core/ui/menu-entries'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { heldFields, moveHeldUploads, sendHeldUpload, whileAdding } from '#cwa/admin/saving/held-uploads'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import { publishBlocked } from '#cwa/admin/saving/publish-permission'
import { useAnnounce } from '#cwa/templates/components/core/ui/field-context'
import { barActionKey, focusWhenReady, managerBar, selectWhenShown } from '#cwa/admin/editing/action-focus'

const props = defineProps<{
  currentIri: string
  resource: CwaResource
}>()

const $cwa = useCwa()
const toast = useCwaToast()
const announce = useAnnounce()
const barAction = inject(barActionKey, undefined)

const addingMeta = computed(() => props.resource?._metadata.adding)
const isPublishable = computed(() => addingMeta.value?.isPublishable)
const isAdding = ref(false)
const blocked = computed(() => publishBlocked($cwa))
const addBlocked = computed(() => isPublishable.value ? undefined : blocked.value)

const buttonOptions = computed<MenuEntry[]>(() => {
  const ops: MenuEntry[] = []
  if (isPublishable.value) {
    ops.push({ group: null, items: [{ label: 'Add and publish', value: 'add-publish', ...(blocked.value ? { disabled: true, disabledReason: blocked.value } : {}) }] })
  }
  ops.push({ group: null, items: [{ label: 'Discard', value: 'add-discard', tone: 'danger' }] })
  return ops
})

async function addResourceAction(publish?: boolean) {
  isAdding.value = true
  try {
    const fields = heldFields($cwa, NEW_RESOURCE_IRI)
    const publishAfter = !!fields.length && !!publish && !!isPublishable.value
    const draft = !!isPublishable.value
    const created = await whileAdding($cwa, async () => {
      const created = await $cwa.resourcesManager.addResourceAction(publishAfter ? false : publish, () => addResourceAction(publish))
      created && fields.length && moveHeldUploads($cwa, NEW_RESOURCE_IRI, created['@id'], fields)
      return created
    })
    if (!created) {
      return
    }
    const bar = managerBar()
    $cwa.admin.emptyStack()
    showAdded(created['@id'], bar)
    if (!fields.length || await uploadHeld(created['@id'], fields, publishAfter, draft)) {
      announce(!draft ? 'Added' : publish ? 'Published' : 'Draft added')
    }
  }
  catch (e) {
    consola.error(e)
  }
  finally {
    isAdding.value = false
  }
}

function showAdded(iri: string, bar: Element | null) {
  const stack = $cwa.admin.resourceStackManager
  selectWhenShown($cwa, iri)
  barAction && focusWhenReady(() => stack.showManager.value && stack.currentIri.value === iri ? barAction() : undefined, [bar])
}

async function uploadHeld(iri: string, fields: string[], publishAfter: boolean, draft: boolean): Promise<boolean> {
  const failed: string[] = []
  for (const field of fields) {
    !await sendHeldUpload($cwa, iri, field) && failed.push(field)
  }
  if (!failed.length) {
    publishAfter && await $cwa.resourcesManager.updateResource({ endpoint: iri, data: { publishedAt: 'now' } })
    return true
  }
  const one = failed.length === 1
  toast.show({
    tone: 'error',
    title: `${draft ? 'Added as a draft' : 'Added'}, without ${one ? 'its file' : 'some of its files'}`,
    description: `The ${one ? 'file couldn\'t' : 'files couldn\'t'} be uploaded. Retry here, or select the component and use Retry on the ${one ? 'file' : 'files'}.`,
    actions: [{ label: 'Retry', primary: true, onClick: () => uploadHeld(iri, failed, publishAfter, draft) }],
  })
  return false
}

async function handleManagerCtaClick() {
  if (addBlocked.value) {
    return
  }
  await addResourceAction(!isPublishable.value)
}

async function handleOption({ value }: MenuItem) {
  if (value === 'add-discard') {
    await $cwa.resourcesManager.confirmDiscardAddingResource() && $cwa.admin.emptyStack()
    return
  }

  if (value === 'add-publish' && !blocked.value) {
    await addResourceAction(true)
  }
}
</script>

<template>
  <CwaUiButton
    :label="isPublishable ? '+ Draft' : '+ Add'"
    :aria-label="isPublishable ? 'Add draft' : 'Add'"
    variant="solid"
    size="sm"
    large-icon
    stretch
    :options="buttonOptions"
    :loading="isAdding"
    :disabled="!!addBlocked"
    :disabled-reason="addBlocked"
    @click="handleManagerCtaClick"
    @select="handleOption"
  />
</template>
