// Opens a control's picker as a bottom sheet on a phone, else as a popover, and returns focus.
import { computed, ref } from 'vue'
import { opensAsSheet } from './sheet-media'

type ElementGetter = () => HTMLElement | null | undefined

export interface SheetOrPopoverOptions {
  id: string
  fallback: ElementGetter
  anchor?: ElementGetter
  canOpen?: () => boolean
}

export function useSheetOrPopover({ id, fallback, anchor, canOpen = () => true }: SheetOrPopoverOptions) {
  const open = ref(false)
  const sheetOpen = ref(false)
  const sheetId = `${id}-sheet`
  const returnTo = ref<HTMLElement | null>()

  function focusedInAnchor() {
    const focused = document.activeElement
    return focused instanceof HTMLElement && anchor?.()?.contains(focused) ? focused : undefined
  }

  function setOpen(next: boolean) {
    const allowed = next && canOpen()
    if (allowed && opensAsSheet()) {
      returnTo.value = focusedInAnchor() ?? fallback()
      sheetOpen.value = true
      return
    }
    open.value = allowed
  }

  function close() {
    open.value = false
    sheetOpen.value = false
  }

  function onAnchorMousedown(event: MouseEvent) {
    opensAsSheet() && event.preventDefault()
  }

  return {
    open,
    sheetOpen,
    sheetId,
    returnTo,
    setOpen,
    anyOpen: computed(() => open.value || sheetOpen.value),
    sheetControls: computed(() => sheetOpen.value ? { 'aria-expanded': 'true' as const, 'aria-controls': sheetId } : {}),
    close,
    onAnchorMousedown,
  }
}
