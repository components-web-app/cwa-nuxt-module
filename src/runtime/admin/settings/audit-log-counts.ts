// Reads the security log's counts beside the list, again whenever a filter other than the page changes.
import { onMounted, ref, shallowRef, watch } from 'vue'
import type Cwa from '#cwa/cwa'
import { isUnknownPlace, readAuditLogCounts } from '#cwa/api/reports/audit-log'
import type { AuditLogCounts } from '#cwa/api/reports/audit-log'
import { apiFilters } from '#cwa/admin/settings/audit-log-filters'
import type { SecurityLogFilters } from '#cwa/admin/settings/audit-log-filters'
import { opensAsSheet } from '#cwa/templates/components/core/ui/sheet-media'

const BARS = 30
const PHONE_BARS = 12

export function useAuditLogCounts($cwa: Pick<Cwa, 'cwaFetch'>, filters: () => SecurityLogFilters, startAgain: () => unknown) {
  const counts = shallowRef<AuditLogCounts>()
  const loading = ref(false)
  const failed = ref(false)
  let requestId = 0

  async function load() {
    const thisRequest = ++requestId
    loading.value = true
    let lostPlace = false
    const read = await readAuditLogCounts($cwa, apiFilters(filters()), opensAsSheet() ? PHONE_BARS : BARS).catch((error) => {
      lostPlace = !!filters().upTo && isUnknownPlace(error)
      return undefined
    })
    if (thisRequest !== requestId) {
      return
    }
    if (lostPlace) {
      startAgain()
      return
    }
    counts.value = read
    failed.value = !read
    loading.value = false
  }

  watch(() => JSON.stringify({ ...filters(), page: undefined }), load)
  onMounted(load)

  return { counts, loading, failed, load }
}
