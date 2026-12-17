// The selection outline's save phase and geometry.
import { computed, onScopeDispose, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { badgeFor } from '../saving/field-badge'
import type { CwaFieldState } from '../../storage/stores/resources/state'

export type SaveOutlinePhase = 'rest' | 'saving' | 'saved' | 'error' | 'conflict'

export const SAVE_OUTLINE_GAP = 300
export const SAVE_OUTLINE_GLOW_FADE = 700
export const SAVE_OUTLINE_SAVED_FOR = SAVE_OUTLINE_GLOW_FADE * 2
export const FOCUS_CUTOUT_OFFSET = 7
export const FOCUS_CUTOUT_RADIUS = 8
export const SAVE_OUTLINE_INSET = 6

export function focusRadiusAt(outset: number) {
  return Math.max(FOCUS_CUTOUT_RADIUS - FOCUS_CUTOUT_OFFSET + outset, 0)
}

export const saveOutlineStyle = {
  'inset': `-${SAVE_OUTLINE_INSET}px`,
  '--save-radius': `${focusRadiusAt(SAVE_OUTLINE_INSET)}px`,
  '--save-for': `${SAVE_OUTLINE_SAVED_FOR}ms`,
}

export function useSaveOutline(states: Ref<CwaFieldState[]>, selection: Ref<unknown>): ComputedRef<SaveOutlinePhase> {
  const busy = computed(() => states.value.some(state => state.status === 'saving'))
  const sweeping = ref(busy.value)
  const saved = ref(false)
  let gapTimer: ReturnType<typeof setTimeout> | undefined
  let savedTimer: ReturnType<typeof setTimeout> | undefined

  function clearTimers() {
    clearTimeout(gapTimer)
    clearTimeout(savedTimer)
  }

  watch(busy, (isBusy) => {
    clearTimeout(gapTimer)
    if (isBusy) {
      clearTimeout(savedTimer)
      saved.value = false
      sweeping.value = true
      return
    }
    if (!sweeping.value) {
      return
    }
    gapTimer = setTimeout(() => {
      sweeping.value = false
      if (badgeFor(states.value).kind) {
        return
      }
      saved.value = true
      savedTimer = setTimeout(() => {
        saved.value = false
      }, SAVE_OUTLINE_SAVED_FOR)
    }, SAVE_OUTLINE_GAP)
  })

  watch(selection, () => {
    clearTimers()
    saved.value = false
    sweeping.value = busy.value
  })

  onScopeDispose(clearTimers)

  return computed(() => {
    if (sweeping.value) {
      return 'saving'
    }
    const kind = badgeFor(states.value).kind
    if (kind) {
      return kind
    }
    return saved.value ? 'saved' : 'rest'
  })
}
