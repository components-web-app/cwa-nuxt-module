// Previews and restores one change history version, asking first and wording what went wrong.
import { CwaActionStopped } from '#cwa/events/cwa-events'
import { computed, ref, shallowRef } from 'vue'
import type { Ref } from 'vue'
import type Cwa from '#cwa/cwa'
import { previewRestore, restoreRefusal, restoreVersion } from '#cwa/api/reports/change-history'
import type { ChangeHistoryVersion, RestorePreview, RestoreRefusal, RestoreResult, VersionSide } from '#cwa/api/reports/change-history'
import { entryTitle, fieldLabel } from '#cwa/admin/settings/change-history-values'
import { humanise } from '#cwa/admin/settings/log-words'
import { fetchComponentUsage } from '#cwa/admin/components/component-usage'
import { publishBlocked } from '#cwa/admin/publish-permission'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { useCwaConfirm } from '#cwa/composables/cwa-confirm'
import { useCwaToast } from '#cwa/composables/cwa-toast'

const REFUSALS: Record<RestoreRefusal['kind'], { tone: 'danger' | 'warning', title: string, final?: true }> = {
  'gone': { tone: 'danger', title: 'It no longer exists, so this version can\'t be restored.', final: true },
  'place-gone': { tone: 'danger', title: 'The component group this version puts it back in no longer exists, so it can\'t be restored.', final: true },
  'race': { tone: 'warning', title: 'Someone changed it while this version was being restored. Nothing was restored.' },
  'address-reused': { tone: 'danger', title: 'Another item now uses this address, so this version can\'t be restored.', final: true },
  'in-trash': { tone: 'warning', title: 'It is in Trash. Restore it from Trash first, then restore this version.', final: true },
  'conflict': { tone: 'danger', title: 'This version wasn\'t restored.' },
  'not-restorable': { tone: 'danger', title: 'This change has no version to restore.', final: true },
  'nothing-before': { tone: 'danger', title: 'There is no version before this change, so it can\'t be restored.', final: true },
  'before-refused': { tone: 'danger', title: 'The version before this change can\'t be restored.', final: true },
  'refused': { tone: 'danger', title: 'This version wasn\'t restored.' },
  'unreachable': { tone: 'danger', title: 'This version wasn\'t restored. Check your connection, then try again.' },
}

export interface VersionRestoreOps {
  version?: () => VersionSide
  preview?: Ref<RestorePreview | undefined>
  restored: (result: RestoreResult | undefined) => unknown
  changed: () => unknown
}

export type VersionRestore = ReturnType<typeof useVersionRestore>

export function useVersionRestore($cwa: Cwa, entry: () => ChangeHistoryVersion, { version = () => 'after', preview = shallowRef<RestorePreview>(), restored, changed }: VersionRestoreOps) {
  const confirm = useCwaConfirm()
  const toast = useCwaToast()
  const gone = ref(false)
  const previewLoading = ref(false)
  const previewFailed = ref(false)
  const refusal = shallowRef<RestoreRefusal>()
  const restoring = ref(false)

  const restorable = computed(() => Object.entries(preview.value?.changes ?? {}).filter(([, change]) => change.restorable !== false))
  const refusalText = computed(() => {
    const kind = refusal.value?.kind
    if (kind === 'address-reused') {
      return { ...REFUSALS[kind], title: `Another ${humanise(entry().resourceType).toLowerCase()} now uses this address, so this version can't be restored.` }
    }
    return kind && REFUSALS[kind]
  })

  const restoreReason = computed(() => {
    if (refusalText.value?.final) {
      return 'This version can\'t be restored.'
    }
    if (previewLoading.value || !preview.value) {
      return 'Wait for what would change.'
    }
    if (!restorable.value.length) {
      return 'Nothing would change.'
    }
    return preview.value.result === 'live' ? publishBlocked($cwa) : undefined
  })

  function refuse(error: unknown) {
    const read = restoreRefusal(error, version())
    refusal.value = read
    ;(read.kind === 'gone' || read.kind === 'address-reused') && (gone.value = true)
    ;['gone', 'place-gone', 'race', 'address-reused', 'conflict'].includes(read.kind) && changed()
    return read
  }

  function settleTyping() {
    return Promise.all($cwa.resources.findAllPublishableIris(entry().resource).map(iri => $cwa.resourcesManager.settleUpdates(iri, false)))
  }

  async function readPreview() {
    previewLoading.value = true
    previewFailed.value = false
    try {
      await settleTyping()
      preview.value = await previewRestore($cwa, entry(), version())
    }
    catch (error) {
      preview.value = undefined
      const read = restoreRefusal(error, version())
      if (REFUSALS[read.kind].final || read.kind === 'conflict') {
        refuse(error)
      }
      else {
        previewFailed.value = true
      }
    }
    finally {
      previewLoading.value = false
    }
  }

  function loadPreview() {
    refusal.value = undefined
    return readPreview()
  }

  function resultText(result: RestorePreview['result']) {
    return result === 'live' ? 'Visitors see it straight away.' : 'It comes back as a draft. Visitors see it only once it is published.'
  }

  function filesLine(fields: string[]) {
    const labels = fields.map(fieldLabel)
    const named = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0]
    const keeps = labels.length > 1 ? 'keep their current files' : 'keeps its current file'
    return `Files aren't restored. ${named} ${keeps}. Upload earlier files again if you need them.`
  }

  async function placesLine() {
    const { resource } = entry()
    const usage = getResourceTypeFromIri(resource) === CwaResourceTypes.COMPONENT ? await fetchComponentUsage($cwa, resource) : undefined
    return usage && usage.total > 1 ? [{ text: `This is used in ${usage.total} places. Restoring changes it in all of them.`, emphasis: 'strong' as const }] : []
  }

  async function restore() {
    const shown = preview.value
    if (!shown || restoring.value || restoreReason.value) {
      return
    }
    const shownEntry = entry()
    const side = version()
    const title = entryTitle(shownEntry)
    restoring.value = true
    refusal.value = undefined
    try {
      if (!await confirm({
        title: side === 'before' ? `Restore “${title}” as it was before this change?` : `Restore this version of “${title}”?`,
        lines: [
          { text: resultText(shown.result), emphasis: shown.result === 'live' ? 'strong' : undefined },
          ...await placesLine(),
          ...(shown.files?.fields.length ? [{ text: filesLine(shown.files.fields), emphasis: 'strong' as const }] : []),
          { text: 'It becomes the newest version in the history, so you can restore another version afterwards.', emphasis: 'muted' },
        ],
        keep: 'Don\'t restore',
        go: 'Restore this version',
        tone: shown.result === 'live' ? 'danger' : 'accent',
      })) {
        return
      }
      const action = { iri: shownEntry.resource, targetIri: shownEntry.resource, from: 'history' as const }
      const restoredVersion = await $cwa.events.run({ name: 'restore', ...action }, () => restoreVersion($cwa, shownEntry, side))
      $cwa.events.tell('cwa:resource:restored', action)
      const result = restoredVersion?.result ?? shown.result
      toast.show({ tone: 'success', title: `“${title}” restored`, description: result === 'live' ? 'Visitors see it now.' : 'It is a draft now. Publish it to show it to visitors.' })
      await restored(restoredVersion)
    }
    catch (error) {
      if (error instanceof CwaActionStopped) {
        console.warn(error.message)
        return
      }
      if (refuse(error).kind === 'race') {
        await readPreview()
      }
    }
    finally {
      restoring.value = false
    }
  }

  return { gone, preview, previewLoading, previewFailed, refusal, refusalText, restorable, restoreReason, restoring, loadPreview, restore, resultText }
}
