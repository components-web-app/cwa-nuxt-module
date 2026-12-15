<!-- The menu a link opens in edit mode: Edit, Visit, Open in new tab or Go to section. -->
<template>
  <CwaUiMenu
    v-model:open="menuOpen"
    :items="items"
    label="Link"
    :at="point"
    side="bottom"
    align="start"
    data-testid="link-menu"
    @open-auto-focus="focusFirstItem"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CwaUiMenu from '#cwa/templates/components/ui/Menu.vue'
import type { MenuItem } from '#cwa/templates/components/core/ui/menu-entries'
import { useCwa } from '#cwa/composables/public/cwa'
import { useRouter } from '#app/composables/router'
import type { ResourceStackItem } from '#cwa/admin/resource-stack-manager'
import { followPageLink, pageLinkLabel, pageLinkOf } from '#cwa/admin/editing/page-link'
import { replayEditClick } from '#cwa/admin/editing/edit-on-click'
import type { EditPoints } from '#cwa/admin/editing/edit-on-click'

const props = defineProps<{
  stack: ResourceStackItem[]
  type: 'page' | 'layout'
  point: { x: number, y: number }
  link: HTMLAnchorElement
  pageSettings?: boolean
  edit?: EditPoints
}>()

const emit = defineEmits<{
  'close': []
  'page-settings': []
}>()

const $cwa = useCwa()
const router = useRouter()
const menuOpen = ref(true)

const pageLink = pageLinkOf(props.link, router.options.history.base)

const items = computed<MenuItem[]>(() => {
  const list: MenuItem[] = []
  const selected = props.stack[0]
  if (props.pageSettings) {
    list.push({ label: 'Edit in page settings', testId: 'link-menu-page-settings', onSelect: () => emit('page-settings') })
  }
  if (selected) {
    list.push({
      label: selected.displayName ? `Edit ${selected.displayName}` : 'Edit',
      testId: 'link-menu-edit',
      onSelect: async () => {
        const stackManager = $cwa.admin.resourceStackManager
        const chosen = await stackManager.selectStack(props.stack, props.type)
        chosen && props.edit && replayEditClick(stackManager, props.edit)
      },
    })
  }
  list.push({
    label: pageLinkLabel(pageLink),
    disabled: pageLink.kind === 'blocked',
    testId: 'link-menu-visit',
    onSelect: () => followPageLink($cwa, router, pageLink),
  })
  return list
})

function focusFirstItem(event: Event) {
  const item = (event.target as HTMLElement | null)?.querySelector<HTMLElement>('[role="menuitem"]')
  if (item) {
    event.preventDefault()
    item.focus()
  }
}

watch(menuOpen, (isOpen) => {
  !isOpen && emit('close')
})
</script>
