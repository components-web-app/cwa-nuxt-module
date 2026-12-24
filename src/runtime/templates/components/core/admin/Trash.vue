<!-- Site settings' Trash tab: deleted components, with Restore, Choose a new place and Permanently delete. -->
<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef } from 'vue'
import type { FetchError } from 'ofetch'
import { useRouter } from 'vue-router'
import CwaUiAlert from '#cwa/templates/components/ui/Alert.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import CwaUiFormSection from '#cwa/templates/components/ui/FormSection.vue'
import Spinner from '#cwa/templates/components/ui/Spinner.vue'
import Pagination from '#cwa/templates/components/core/ui/Pagination.vue'
import OrphanRow from './OrphanRow.vue'
import { deletePosition, readBin } from '#cwa/api/reports/component-bin'
import { restoreFromTrash } from '#cwa/admin/components/component-trash'
import { CwaActionStopped } from '#cwa/events/cwa-events'
import type { BinEntry } from '#cwa/api/reports/component-bin'
import { componentTypeName, trashOrigin, trashRefusal, trashTitle } from '#cwa/admin/components/trash-words'
import type { TrashRefusal } from '#cwa/admin/components/trash-words'
import { chooseNewPlace } from '#cwa/admin/components/choose-new-place'
import { useQueryFilteredList } from '#cwa/admin/settings/query-filtered-list'
import { isDeletedUser } from '#cwa/admin/settings/log-words'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { useCwa } from '#cwa/composables/cwa'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { cantUndo } from '#cwa/admin/dialogs/cant-undo'

type Action = 'restore' | 'place' | 'delete'

const $cwa = useCwa()
const router = useRouter()
const confirm = useCwaConfirm()
const toast = useCwaToast()
const root = useTemplateRef<HTMLElement>('root')
const refusals = reactive(new Map<string, TrashRefusal>())
const busy = ref<{ position: string, action: Action }>()

const { page, data: bin, loading, failed, unavailable, load } = useQueryFilteredList({
  keys: [] as readonly never[],
  filters: () => ({}),
  read: ({ page }: { page: number }) => readBin($cwa, page),
  refused: (error) => {
    const status = (error as FetchError).statusCode
    if (status === 403 || status === 404) {
      return { unavailable: true }
    }
    return { failed: status ? `Trash couldn't be loaded. The server answered ${status}.` : 'Trash couldn\'t be loaded. Check your connection, then try again.' }
  },
})

const rows = computed(() => bin.value?.entries.map((entry) => {
  const refusal = refusals.get(entry.position)
  const inside = entry.originalPlaceExists && !entry.layout && !entry.renderedOn.length
  const author = isDeletedUser(entry.deletedBy?.username) ? 'a deleted user' : entry.deletedBy?.username
  return {
    entry,
    name: trashTitle(entry),
    type: entry.label?.trim() && entry.componentType ? componentTypeName(entry.componentType) : undefined,
    origin: trashOrigin(entry),
    deleted: `Deleted${author ? ` by ${author}` : ''} on ${formatDateTime(entry.deletedAt)}`,
    removed: entry.removedAt ? `Will be permanently deleted from ${formatDateTime(entry.removedAt)}` : undefined,
    refusal: refusal?.text,
    note: refusal
      ? undefined
      : !entry.component
          ? 'Its content no longer exists, so it can\'t be restored.'
          : !entry.originalPlaceExists
              ? 'Its old place no longer exists.'
              : inside ? 'Its old place is in something that isn\'t on any page now, such as another component in Trash. Restoring puts it back there.' : undefined,
    newPlace: !!entry.component && (!entry.originalPlaceExists || !!refusal?.newPlace),
    restorable: !!entry.component && entry.originalPlaceExists && (!refusal || (!refusal.newPlace && !refusal.gone)),
  }
}))

type Row = NonNullable<typeof rows.value>[number]

const countText = computed(() => {
  const total = bin.value?.totalItems
  return total ? `${total} ${total === 1 ? 'component' : 'components'}` : undefined
})

const isBusy = (row: Row, action: Action) => busy.value?.position === row.entry.position && busy.value.action === action

async function work(row: Row, action: Action, run: () => Promise<unknown>) {
  if (busy.value) {
    return
  }
  const { position } = row.entry
  busy.value = { position, action }
  refusals.delete(position)
  try {
    await run()
  }
  catch (error) {
    if (error instanceof CwaActionStopped) {
      console.warn(error.message)
      return
    }
    const refusal = trashRefusal(error)
    if (refusal.gone) {
      toast.show({ tone: 'info', title: `“${row.name}” isn't in Trash any more` })
      await removed(row)
      return
    }
    refusals.set(position, refusal)
  }
  finally {
    busy.value = undefined
  }
}

async function removed(row: Row) {
  const index = bin.value?.entries.findIndex(entry => entry.position === row.entry.position) ?? 0
  await load()
  await nextTick()
  const shown = root.value?.querySelectorAll<HTMLElement>('[data-trash-row]')
  const next = shown?.[Math.min(index, shown.length - 1)]
  ;(next ?? root.value)?.focus()
}

function pageLink({ renderedOn }: BinEntry) {
  return renderedOn.find(page => page.routePath)?.routePath
}

function restore(row: Row) {
  return work(row, 'restore', async () => {
    await restoreFromTrash($cwa, row.entry.position, row.entry.component ?? undefined)
    const path = pageLink(row.entry)
    toast.show({
      tone: 'success',
      title: `“${row.name}” restored`,
      duration: 10_000,
      actions: path ? [{ label: 'View page', onClick: () => void router.push(path) }] : undefined,
    })
    await removed(row)
  })
}

function choosePlace(row: Row) {
  return work(row, 'place', async () => {
    if (!await chooseNewPlace($cwa, router, { ...row.entry, component: row.entry.component! }, row.name)) {
      refusals.set(row.entry.position, { text: 'It couldn\'t be loaded. Try again.', newPlace: true, gone: false })
    }
  })
}

function deleteForGood(row: Row) {
  return work(row, 'delete', async () => {
    if (!await confirm({
      title: `Permanently delete “${row.name}”?`,
      lines: [{ text: 'It will be removed from Trash.' }, cantUndo()],
      keep: 'Keep in Trash',
      go: 'Permanently delete',
    })) {
      return
    }
    await deletePosition($cwa, row.entry.position)
    toast.show({ tone: 'success', title: `“${row.name}” permanently deleted` })
    await removed(row)
  })
}
</script>

<template>
  <div
    ref="root"
    tabindex="-1"
    data-testid="trash"
    class="cwa:outline-1 cwa:outline-transparent"
  >
    <CwaUiAlert
      v-if="unavailable"
      tone="info"
      title="Your account can't see Trash."
      data-testid="trash-unavailable"
    />
    <template v-else>
      <p class="cwa:mt-0 cwa:mb-section-head cwa:text-helper cwa:text-fg-muted">
        Components you delete from a page or layout are kept here for a while, so you can put them back. Pages, page data and any component that page data holds are permanently deleted straight away.
      </p>
      <p
        v-if="countText"
        class="cwa:mt-0 cwa:mb-section-head cwa:text-helper cwa:tabular-nums cwa:text-fg-muted"
        data-testid="trash-count"
      >
        {{ countText }}
      </p>
      <CwaUiAlert
        v-if="failed"
        tone="danger"
        :title="failed"
        data-testid="trash-failed"
        class="cwa:mb-stack"
      >
        <template #actions>
          <CwaUiButton
            label="Retry"
            data-testid="trash-retry"
            @click="load"
          />
        </template>
      </CwaUiAlert>
      <div
        :class="{ 'cwa:opacity-60 cwa:transition-opacity': (loading || failed) && rows }"
        :aria-busy="loading ? 'true' : undefined"
      >
        <CwaUiFormSection v-if="rows">
          <p
            v-if="!rows.length"
            class="cwa:m-0 cwa:text-control cwa:text-fg-muted"
            data-testid="trash-empty"
          >
            Trash is empty.
          </p>
          <ul
            v-else
            role="list"
            aria-label="Trash"
            class="cwa:m-0 cwa:list-none cwa:p-0"
          >
            <OrphanRow
              v-for="row of rows"
              :key="row.entry.position"
              tabindex="-1"
              data-trash-row
              data-testid="trash-row"
              class="cwa:outline-1 cwa:outline-transparent"
            >
              <span class="cwa:text-control cwa:font-semibold cwa:text-fg cwa:wrap-anywhere">{{ row.name }}</span>
              <span
                v-if="row.type || row.origin"
                class="cwa:text-helper cwa:text-fg-secondary cwa:wrap-anywhere"
                data-testid="trash-origin"
              >{{ [row.type, row.origin].filter(Boolean).join(' · ') }}</span>
              <span class="cwa:text-helper cwa:text-fg-muted">{{ row.deleted }}</span>
              <span
                v-if="row.removed"
                class="cwa:text-helper cwa:text-fg-muted"
              >{{ row.removed }}</span>
              <span
                v-if="row.note"
                class="cwa:text-helper cwa:text-fg-secondary"
                data-testid="trash-note"
              >{{ row.note }}</span>
              <span
                role="status"
                class="cwa:text-helper cwa:text-danger-fg cwa:empty:hidden"
                data-testid="trash-refusal"
              >{{ row.refusal }}</span>
              <template #actions>
                <CwaUiButton
                  v-if="row.restorable"
                  size="sm"
                  label="Restore"
                  :aria-label="`Restore ${row.name}`"
                  :loading="isBusy(row, 'restore')"
                  :disabled="!!busy && !isBusy(row, 'restore')"
                  data-testid="trash-restore"
                  @click="restore(row)"
                />
                <CwaUiButton
                  v-if="row.newPlace"
                  size="sm"
                  label="Choose a new place"
                  :aria-label="`Choose a new place for ${row.name}`"
                  :loading="isBusy(row, 'place')"
                  :disabled="!!busy && !isBusy(row, 'place')"
                  data-testid="trash-place"
                  @click="choosePlace(row)"
                />
                <CwaUiButton
                  size="sm"
                  tone="danger"
                  label="Permanently delete"
                  :aria-label="`Permanently delete ${row.name}`"
                  :loading="isBusy(row, 'delete')"
                  :disabled="!!busy && !isBusy(row, 'delete')"
                  data-testid="trash-delete"
                  @click="deleteForGood(row)"
                />
              </template>
            </OrphanRow>
          </ul>
        </CwaUiFormSection>
        <p
          v-else-if="!failed"
          role="status"
          class="cwa:m-0 cwa:flex cwa:items-center cwa:gap-2 cwa:text-control cwa:text-fg-muted"
        >
          <Spinner />Loading Trash…
        </p>
      </div>
      <Pagination
        v-if="bin && bin.totalItems > bin.itemsPerPage"
        v-model:page="page"
        :total="bin.totalItems"
        :per-page="bin.itemsPerPage"
        label="Trash pages"
        class="cwa:mt-6"
      />
    </template>
  </div>
</template>
