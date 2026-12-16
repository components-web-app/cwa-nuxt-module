// Loads an orphan report, requests a scan and polls until it changes.
import { computed, getCurrentScope, onScopeDispose, ref } from 'vue'
import type { Ref } from 'vue'
import { consola as logger } from 'consola'
import { useCwa } from '#cwa/composables/public/cwa'
import type { OrphanedFileReport, OrphanedResourceReport } from '#cwa/api/reports/orphaned-resources'

const SCAN_POLL_ATTEMPTS = 5
const SCAN_POLL_INTERVAL = 2000

export function statusLabel(error: unknown) {
  return (error as { statusCode?: number } | undefined)?.statusCode || 'network error'
}

export function isNotFound(error: unknown) {
  return (error as { statusCode?: number } | undefined)?.statusCode === 404
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done)
  })
}

interface OrphanReportSource<T extends { generatedAt: string }> {
  name: string
  fetchReport: (background?: boolean) => Promise<T>
  requestScan: () => Promise<void>
  count: (report: T) => number
}

export interface OrphanReportOptions<T> {
  onReport?: (report: T) => void
}

function useOrphanReport<T extends { generatedAt: string }>(source: OrphanReportSource<T>, ops: OrphanReportOptions<T>) {
  const loading = ref(true)
  const report = ref<T | null>() as Ref<T | null | undefined>
  const loadError = ref<string>()
  const scanError = ref<string>()
  const scanning = ref(false)
  const scanPending = ref(false)

  const orphanCount = computed(() => report.value ? source.count(report.value) : 0)

  const disposed = new AbortController()
  if (getCurrentScope()) {
    onScopeDispose(() => disposed.abort())
  }

  function reportLoadFailure(error: unknown) {
    logger.error(`[CWA] Could not load the ${source.name} report`, error)
    return `The report could not be loaded (${statusLabel(error)}). Please try again.`
  }

  function applyReport(newReport: T) {
    report.value = newReport
    ops.onReport?.(newReport)
  }

  async function fetchReport(background?: boolean): Promise<T | null> {
    try {
      return await source.fetchReport(background)
    }
    catch (error) {
      if (isNotFound(error)) {
        return null
      }
      throw error
    }
  }

  async function loadReport() {
    loading.value = true
    loadError.value = undefined
    try {
      const fetched = await fetchReport()
      if (fetched) {
        applyReport(fetched)
      }
      else {
        report.value = null
      }
    }
    catch (error) {
      loadError.value = reportLoadFailure(error)
    }
    finally {
      loading.value = false
    }
  }

  async function refreshReport() {
    const fetched = await fetchReport()
    if (!fetched) {
      return false
    }
    applyReport(fetched)
    return true
  }

  async function pollForNewReport(previous: string | undefined) {
    for (let attempt = 0; attempt <= SCAN_POLL_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        await wait(SCAN_POLL_INTERVAL, disposed.signal)
        if (disposed.signal.aborted) {
          return
        }
      }
      const fetched = await fetchReport(attempt > 0)
      if (disposed.signal.aborted) {
        return
      }
      if (fetched && fetched.generatedAt !== previous) {
        applyReport(fetched)
        return true
      }
    }
    return false
  }

  async function scan() {
    if (scanning.value) {
      return
    }
    scanning.value = true
    scanPending.value = false
    scanError.value = undefined
    loadError.value = undefined
    try {
      try {
        await source.requestScan()
      }
      catch (error) {
        if (disposed.signal.aborted) {
          return
        }
        scanError.value = `The scan could not be requested (${statusLabel(error)}). Please try again.`
        logger.error(`[CWA] Could not request an ${source.name} scan`, error)
        return
      }
      if (disposed.signal.aborted) {
        return
      }
      try {
        const found = await pollForNewReport(report.value?.generatedAt)
        if (disposed.signal.aborted) {
          return
        }
        scanPending.value = !found
      }
      catch (error) {
        if (disposed.signal.aborted) {
          return
        }
        scanError.value = reportLoadFailure(error)
      }
    }
    finally {
      if (!disposed.signal.aborted) {
        scanning.value = false
      }
    }
  }

  return {
    loading,
    report,
    orphanCount,
    loadError,
    scanError,
    scanning,
    scanPending,
    loadReport,
    refreshReport,
    scan,
  }
}

export function useOrphanedResourceReport(ops: OrphanReportOptions<OrphanedResourceReport> = {}) {
  const $cwa = useCwa()
  return useOrphanReport<OrphanedResourceReport>({
    name: 'orphaned resources',
    fetchReport: background => $cwa.orphanedResources.fetchReport(background),
    requestScan: () => $cwa.orphanedResources.requestScan(),
    count: report => (report.components?.length || 0) + (report.componentPositions?.length || 0) + (report.componentGroups?.length || 0),
  }, ops)
}

export function useOrphanedFileReport(ops: OrphanReportOptions<OrphanedFileReport> = {}) {
  const $cwa = useCwa()
  const state = useOrphanReport<OrphanedFileReport>({
    name: 'orphaned files',
    fetchReport: background => $cwa.orphanedResources.fetchFileReport(background),
    requestScan: () => $cwa.orphanedResources.requestFileScan(),
    count: report => report.orphanedFiles?.length || 0,
  }, ops)
  const missingCount = computed(() => state.report.value?.missingFiles?.length || 0)
  const invalidCount = computed(() => state.report.value?.invalidFiles?.length || 0)
  return { ...state, missingCount, invalidCount }
}
