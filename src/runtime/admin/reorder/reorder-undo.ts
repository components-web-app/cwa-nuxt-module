// The Undo toast after a drag reorder, withdrawn once the order or the page changes.
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import type Cwa from '#cwa/cwa'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'

const TOAST_ID = 'cwa-order-changed'
const TOAST_MS = 10_000

interface UndoableMove {
  groupIri: string
  order: string | undefined
  page: string | undefined
}

export function useReorderUndo($cwa: Cwa) {
  const toast = useCwaToast()
  const latest = shallowRef<UndoableMove>()

  const orderOf = (groupIri: string) => $cwa.resources.getOrderedPositionsForGroup(groupIri, false)?.join()

  const stands = (move: UndoableMove) => orderOf(move.groupIri) === move.order && $cwa.resources.displayPageIri.value === move.page

  function withdraw() {
    if (latest.value) {
      latest.value = undefined
      toast.dismiss(TOAST_ID)
    }
  }

  async function undo(move: UndoableMove, moveBack: () => void) {
    latest.value = undefined
    await $cwa.resourcesManager.queueComponentGroupWrite(move.groupIri, () => $cwa.resourcesManager.refreshComponentGroupOrder(move.groupIri))
    if (stands(move)) {
      moveBack()
      return
    }
    toast.show({ tone: 'info', title: 'Order not undone', description: 'It has been changed again since.' })
  }

  function offer(groupIri: string, moveBack: () => void) {
    const move = { groupIri, order: orderOf(groupIri), page: $cwa.resources.displayPageIri.value }
    latest.value = move
    toast.show({
      id: TOAST_ID,
      tone: 'success',
      title: 'Order changed',
      duration: TOAST_MS,
      actions: [{ label: 'Undo', onClick: () => undo(move, moveBack) }],
    })
  }

  watch(() => !!latest.value && !stands(latest.value), changed => changed && withdraw())
  onBeforeUnmount(withdraw)

  return { offer }
}
