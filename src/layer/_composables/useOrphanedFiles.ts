// The orphaned files report: its rows, deletes and views.
import { computed, reactive } from 'vue'
import type { InvalidFile, MissingFile, OrphanedFile, OrphanedFileDeletionRequest, OrphanedFileDeletionResult, OrphanedFileRejection } from '#cwa/api/reports/orphaned-resources'
import { useCwa } from '#cwa/composables/cwa'
import { useOrphanedFileReport } from './useOrphanReport'
import { deletionConfirm, useOrphanDeletion } from './useOrphanDeletion'
import type { DeletableRow, OrphanDeleteOutcome } from './useOrphanDeletion'
import { useOrphanView } from './useOrphanView'
import type { ViewableRow } from './useOrphanView'

const REJECTION_REASONS: Record<OrphanedFileRejection['reason'], string> = {
  not_orphaned: 'Kept: something references it again.',
  not_found: 'Already gone.',
  delete_failed: 'Could not be deleted from storage.',
  unknown: 'Kept: it does not look like a file the CWA uploaded, so it is never deleted from here.',
}

export interface OrphanedFileRow extends DeletableRow, OrphanedFile {
  key: string
}

export interface UnknownFileRow extends OrphanedFile {
  key: string
}

export interface MissingFileRow extends ViewableRow, OrphanedFile {
  key: string
}

export interface InvalidFileRow extends OrphanedFile {
  key: string
  iri: string
  field: string
  violations: string[]
}

export type OrphanedFileDeleteOutcome = OrphanDeleteOutcome<{ path: string, reason: string }>

function fileKey({ adapter, path }: OrphanedFile) {
  return JSON.stringify([adapter, path])
}

function createOrphanedRow(file: OrphanedFile): OrphanedFileRow {
  return { key: fileKey(file), adapter: file.adapter, path: file.path, deleting: false }
}

function createMissingRow(file: MissingFile): MissingFileRow {
  return { key: JSON.stringify([file.resource, file.adapter, file.path]), iri: file.resource, adapter: file.adapter, path: file.path, viewOpen: false, viewLoading: false }
}

function createInvalidRow(file: InvalidFile): InvalidFileRow {
  return { key: JSON.stringify([file.resource, file.field, file.adapter, file.path]), iri: file.resource, field: file.field, adapter: file.adapter, path: file.path, violations: file.violations }
}

function filesLabel(count: number) {
  return `${count} ${count === 1 ? 'file' : 'files'}`
}

export function useOrphanedFiles() {
  const $cwa = useCwa()

  const orphanedFiles = reactive<{ rows: OrphanedFileRow[], error?: string }>({ rows: [] })
  const unknownFiles = reactive<{ rows: UnknownFileRow[] }>({ rows: [] })
  const missingFiles = reactive<{ rows: MissingFileRow[] }>({ rows: [] })
  const invalidFiles = reactive<{ rows: InvalidFileRow[] }>({ rows: [] })

  const reportState = useOrphanedFileReport({
    onReport(report) {
      orphanedFiles.rows = (report.orphanedFiles || []).map(createOrphanedRow)
      unknownFiles.rows = (report.unknownFiles || []).map(file => ({ key: fileKey(file), adapter: file.adapter, path: file.path }))
      missingFiles.rows = (report.missingFiles || []).map(createMissingRow)
      invalidFiles.rows = (report.invalidFiles || []).map(createInvalidRow)
    },
  })
  const { report, scanning } = reportState

  const hasReport = computed(() => report.value === undefined ? undefined : report.value !== null)
  const generatedAt = computed(() => report.value?.generatedAt)
  const totalCount = computed(() => orphanedFiles.rows.length)

  function describeOutcome(result: OrphanedFileDeletionResult): OrphanedFileDeleteOutcome {
    const count = result.deleted?.length || 0
    return {
      summary: count ? `Deleted ${filesLabel(count)}.` : 'Nothing was deleted.',
      rejected: (result.rejected || []).map(({ path, reason }) => ({ path, reason: REJECTION_REASONS[reason] || 'Not deleted.' })),
    }
  }

  function removeLocally(result: OrphanedFileDeletionResult) {
    const deleted = new Set((result.deleted || []).map(fileKey))
    const gone = new Set((result.rejected || []).filter(({ reason }) => reason === 'not_found').map(({ path }) => path))
    orphanedFiles.rows = orphanedFiles.rows.filter(row => !deleted.has(row.key) && !gone.has(row.path))
  }

  const deletion = useOrphanDeletion<OrphanedFileDeletionRequest, OrphanedFileDeletionResult, { path: string, reason: string }>({
    name: 'orphaned files',
    scanning,
    send: request => $cwa.orphanedResources.deleteOrphanedFiles(request),
    describe: describeOutcome,
    refreshReport: reportState.refreshReport,
    removeLocally,
    clearErrors() {
      orphanedFiles.error = undefined
      for (const row of orphanedFiles.rows) {
        row.error = undefined
      }
    },
  })
  const { busy, deleteError } = deletion

  function scan() {
    if (busy.value) {
      return Promise.resolve()
    }
    deletion.clearOutcome()
    return reportState.scan()
  }

  function deleteRow(row: OrphanedFileRow) {
    return deletion.run(
      deletionConfirm({
        title: 'Delete this file?',
        lines: ['It will be checked again first, then permanently deleted from storage, from every adapter where it is orphaned.'],
        go: 'Permanently delete',
      }),
      { paths: [row.path] },
      orphanedFiles.rows.filter(({ path }) => path === row.path),
      (label) => {
        row.error = `It could not be deleted (${label}).`
      },
    )
  }

  function deleteSection() {
    const rows = [...orphanedFiles.rows]
    if (!rows.length) {
      return Promise.resolve()
    }
    return deletion.run(
      deletionConfirm({
        title: `Delete ${rows.length} orphaned ${rows.length === 1 ? 'file' : 'files'}?`,
        lines: ['Each is checked again first, then permanently deleted from storage.'],
        go: `Permanently delete ${filesLabel(rows.length)}`,
        typed: { noun: 'number of files', value: String(rows.length) },
      }),
      { paths: rows.map(row => row.path) },
      rows,
      (label) => {
        orphanedFiles.error = `They could not be deleted (${label}).`
      },
    )
  }

  function deleteAll() {
    if (!totalCount.value) {
      return Promise.resolve()
    }
    return deletion.run(
      deletionConfirm({
        title: `Delete all ${totalCount.value} orphaned files?`,
        lines: ['Everything is checked again first. Whatever is still unused is permanently deleted from storage, including anything that has become unused since the last scan. Unknown files, missing files and invalid files are never deleted.'],
        go: 'Permanently delete everything',
        typed: { noun: 'number of files', value: String(totalCount.value) },
      }),
      { all: true },
      [...orphanedFiles.rows],
      (label) => {
        deleteError.value = `The orphaned files could not be deleted (${label}). Please try again.`
      },
    )
  }

  return {
    loading: reportState.loading,
    hasReport,
    generatedAt,
    loadError: reportState.loadError,
    scanError: reportState.scanError,
    scanning,
    scanPending: reportState.scanPending,
    busy,
    deleteOutcome: deletion.deleteOutcome,
    deleteError,
    orphanedFiles,
    unknownFiles,
    missingFiles,
    invalidFiles,
    totalCount,
    loadReport: reportState.loadReport,
    scan,
    toggleView: useOrphanView().toggleView,
    deleteRow,
    deleteSection,
    deleteAll,
  }
}
