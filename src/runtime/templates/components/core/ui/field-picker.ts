// How a field's picker opens: as a bottom sheet on a phone, else as a popover, with focus return and the trigger's aria state.
import { computed, ref } from 'vue'
import { opensAsSheet } from './sheet-media'

type ElementGetter = () => HTMLElement | null | undefined

export interface FieldPickerOptions {
  id: string
  fallback: ElementGetter
  anchor?: ElementGetter
  canOpen?: () => boolean
}

export function useFieldPicker({ id, fallback, anchor, canOpen = () => true }: FieldPickerOptions) {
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
