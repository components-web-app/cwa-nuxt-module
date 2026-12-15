// Drag and keyboard reordering of admin list rows, saved through the extension's function.
import { nextTick, onBeforeUnmount, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { consola as logger } from 'consola'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { createPositionDrag } from '#cwa/admin/reorder/position-drag'
import type { DragBox, DropLine } from '#cwa/admin/reorder/position-drag'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { prefersReducedMotion } from '#cwa/templates/components/core/ui/sheet-media'

export type CwaListReorder = (items: CwaResource[]) => unknown

export interface ListReorderContext {
  shown: () => boolean
  enabled: () => boolean
  dragged: Readonly<Ref<ListRowDrag | undefined>>
  register: (iri: string, row: HTMLElement) => () => void
  press: (event: PointerEvent, iri: string, name: string) => void
  nudge: (iri: string, by: 1 | -1, name: string) => void
}

export interface ListRowDrag {
  iri: string
  line: DropLine | undefined
}

interface ListReorderOptions {
  items: Ref<CwaResource[]>
  itemFor: (item: CwaResource) => CwaResource
  shown: () => boolean
  enabled: () => boolean
  save: CwaListReorder
  reload: () => unknown
  announce: (message: string) => void
}

const TOAST_ID = 'cwa-list-order'
const UNDO_MS = 10_000
const NUDGE_SAVE_MS = 400
const SLIDE_MS = 150

function visibleArea() {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement)
  return {
    top: Number.parseFloat(scrollPaddingTop) || 0,
    bottom: window.innerHeight - (Number.parseFloat(scrollPaddingBottom) || 0),
  }
}

function reasonFor({ statusCode, detail, request }: { statusCode?: number, detail?: unknown, request?: unknown }) {
  if (statusCode) {
    return typeof detail === 'string' && detail ? detail : `The server answered ${statusCode}.`
  }
  return request ? 'The server couldn\'t be reached.' : undefined
}

export function useListReorder({ items, itemFor, shown, enabled, save, reload, announce }: ListReorderOptions) {
  const { resourcesManager } = useCwa()
  const toast = useCwaToast()
  const rows = new Map<string, HTMLElement>()
  const dragged = shallowRef<ListRowDrag>()

  let draggedName = ''
  let mounted = true
  let before: string[] | undefined
  let saved: string[] = []
  let next: string[] | undefined
  let undoing = false
  let waiting: ReturnType<typeof setTimeout> | undefined
  let sending: Promise<void> | undefined

  const order = () => items.value.map(item => item['@id'])
  const withdrawUndo = () => toast.dismiss(TOAST_ID)

  function boxOf(iri: string): DragBox | undefined {
    const rect = rows.get(iri)?.getBoundingClientRect()
    return rect && { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
  }

  function arrange(iris: string[]) {
    const focused = document.activeElement
    const focusedRow = [...rows.values()].find(row => row.contains(focused))
    const tops = new Map([...rows.values()].map(row => [row, row.getBoundingClientRect().top]))
    items.value = iris.flatMap(iri => items.value.find(item => item['@id'] === iri) ?? [])
    nextTick(() => {
      if (focusedRow?.contains(focused) && document.activeElement !== focused) {
        (focused as HTMLElement).focus({ preventScroll: true })
      }
      if (prefersReducedMotion()) {
        return
      }
      for (const [row, top] of tops) {
        const moved = top - row.getBoundingClientRect().top
        moved && row.animate([{ translate: `0 ${moved}px` }, { translate: '0 0' }], { duration: SLIDE_MS, easing: 'ease-out' })
      }
    })
  }

  async function failureOf(iris: string[]) {
    const known = new Set(resourcesManager.errors.map(error => error.timestamp))
    let failure: { reason?: string } | undefined
    try {
      await save(iris.flatMap(iri => items.value.filter(item => item['@id'] === iri).map(itemFor)))
    }
    catch (error) {
      logger.error('[CWA] Could not save the list order', error)
      const { statusCode, data, request } = (error ?? {}) as { statusCode?: number, data?: { detail?: unknown }, request?: unknown }
      failure = { reason: reasonFor({ statusCode, detail: data?.detail, request }) }
    }
    for (const error of resourcesManager.errors.filter(({ timestamp }) => !known.has(timestamp))) {
      failure ??= { reason: reasonFor({ statusCode: error.statusCode, detail: error.detail, request: true }) }
      resourcesManager.removeError(error.timestamp)
    }
    return failure
  }

  function putBack(reason?: string) {
    before = undefined
    toast.show({ id: `${TOAST_ID}-error`, tone: 'error', title: 'The new order couldn\'t be saved.', description: reason })
    if (mounted) {
      arrange(saved)
      reload()
    }
  }

  function offerUndo(back: string[]) {
    before = undefined
    if (mounted && !undoing && back.join() !== saved.join()) {
      toast.show({
        id: TOAST_ID,
        tone: 'success',
        title: 'Order changed',
        duration: UNDO_MS,
        actions: [{ label: 'Undo', onClick: () => undo(back) }],
      })
    }
  }

  async function sendNewest() {
    while (next && !waiting) {
      const iris = next
      next = undefined
      const failure = await failureOf(iris)
      if (!failure) {
        saved = iris
      }
      else if (!next) {
        sending = undefined
        putBack(failure.reason)
        return
      }
    }
    sending = undefined
    if (!next) {
      offerUndo(before!)
    }
  }

  async function settle() {
    clearTimeout(waiting)
    waiting = undefined
    if (next && !sending) {
      sending = sendNewest()
    }
    await sending
  }

  function change(iris: string[], { wait = 0, undo = false } = {}) {
    withdrawUndo()
    toast.dismiss(`${TOAST_ID}-error`)
    if (!before) {
      before = saved = order()
    }
    undoing = undo
    next = iris
    arrange(iris)
    clearTimeout(waiting)
    waiting = wait ? setTimeout(settle, wait) : undefined
    wait || settle()
  }

  function undo(back: string[]) {
    if (mounted && enabled()) {
      change(back, { undo: true })
      announce('Order put back')
    }
  }

  function move(from: number, to: number, name: string, wait?: number) {
    const iris = order()
    iris.splice(to, 0, ...iris.splice(from, 1))
    change(iris, { wait })
    announce(`${name}, position ${to + 1} of ${iris.length}`)
  }

  const drag = createPositionDrag({
    positions: order,
    boxOf,
    ghostOf: (iri) => {
      const row = rows.get(iri)!
      return { elements: [row], container: row.closest<HTMLElement>('[role="table"]')! }
    },
    viewport: visibleArea,
    onReorder: ({ from, to }) => shown() && enabled() && move(from, to, draggedName),
    onChange: (state) => {
      dragged.value = state && { iri: state.positionIri, line: state.line }
    },
  })

  const context: ListReorderContext = {
    shown,
    enabled,
    dragged,
    register: (iri, row) => {
      rows.set(iri, row)
      return () => rows.get(iri) === row && rows.delete(iri)
    },
    press: (event, iri, name) => {
      if (enabled()) {
        draggedName = name
        drag.start(event, iri, event.currentTarget as HTMLElement)
      }
    },
    nudge: (iri, by, name) => {
      const from = order().indexOf(iri)
      const to = from + by
      if (enabled() && !dragged.value && to >= 0 && to < items.value.length) {
        move(from, to, name, NUDGE_SAVE_MS)
        nextTick(() => rows.get(iri)?.scrollIntoView({ block: 'nearest' }))
      }
    },
  }

  onBeforeUnmount(() => {
    mounted = false
    drag.stop()
    withdrawUndo()
    settle()
  })

  return { context, dragged, settle, withdrawUndo }
}
