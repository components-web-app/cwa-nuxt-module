// Counts the security log's events newer than those on screen, when Mercure says it changed and once a minute.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type Cwa from '#cwa/cwa'
import { AUDIT_LOG_PATH, auditLogRefusal, readAuditLog } from '#cwa/api/reports/audit-log'
import type { AuditLogPage } from '#cwa/api/reports/audit-log'
import { apiFilters } from '#cwa/admin/settings/audit-log-filters'
import type { SecurityLogFilters } from '#cwa/admin/settings/audit-log-filters'
import { dayEndInstant } from '#cwa/resources/date-time-input'

const AUDIT_LOG_UPDATE_TYPE = 'CwaAuditLogUpdate'
const READ_AGAIN_AFTER = 6000
const CHECK_EVERY = 60000

function hasEnded({ before, to }: SecurityLogFilters) {
  const lastDayEnds = dayEndInstant(to)
  return !!before || (!!lastDayEnds && Date.parse(lastDayEnds) < Date.now())
}

function lostAccess(error: unknown) {
  const refusal = auditLogRefusal(error)
  return refusal.kind === 'signed-out' || refusal.kind === 'forbidden' || (refusal.kind === 'failed' && refusal.status === 404)
}

export function useNewAuditLogEvents($cwa: Pick<Cwa, 'cwaFetch' | 'connectMercure' | 'events'>, filters: () => SecurityLogFilters, shown: () => AuditLogPage | undefined) {
  const count = ref(0)
  const since = computed(() => {
    const { page = 1, upTo, ...chosen } = filters()
    const newerThan = upTo ?? (page === 1 ? shown()?.entries[0]?.id : undefined)
    return { chosen, newerThan, total: newerThan ? undefined : shown()?.totalItems }
  })
  let requestId = 0
  let again: ReturnType<typeof setTimeout> | undefined
  let check: ReturnType<typeof setInterval> | undefined
  let stopListening: (() => void) | undefined

  async function read() {
    const { chosen, newerThan, total } = since.value
    if (!shown() || hasEnded(chosen)) {
      return
    }
    const thisRequest = ++requestId
    try {
      const { totalItems } = await readAuditLog($cwa, { ...apiFilters(chosen), newerThan }, { background: true })
      thisRequest === requestId && (count.value = Math.max(0, totalItems - (total ?? 0)))
    }
    catch (error) {
      lostAccess(error) && stop()
    }
  }

  function updated() {
    read()
    clearTimeout(again)
    again = setTimeout(read, READ_AGAIN_AFTER)
  }

  function stop() {
    stopListening?.()
    stopListening = undefined
    clearTimeout(again)
    clearInterval(check)
  }

  watch(() => JSON.stringify(since.value), () => {
    requestId++
    count.value = 0
  }, { flush: 'sync' })

  onMounted(() => {
    stopListening = $cwa.events.on('cwa:mercure:received', ({ message }) => {
      if (message?.['@type'] !== AUDIT_LOG_UPDATE_TYPE) {
        return
      }
      updated()
      return true
    })
    $cwa.connectMercure(AUDIT_LOG_PATH)
    check = setInterval(() => document.visibilityState === 'visible' && read(), CHECK_EVERY)
  })
  onBeforeUnmount(stop)

  return count
}
