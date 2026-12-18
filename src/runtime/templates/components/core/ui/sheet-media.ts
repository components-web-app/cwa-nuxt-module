// Media queries for when pickers open as a bottom sheet and when motion is reduced, and a ref that follows any media query.
import { getCurrentScope, onScopeDispose, ref } from 'vue'

export const SHEET_QUERY = '(max-width: 639.98px)'

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function matches(query: string) {
  return typeof window !== 'undefined' && !!window.matchMedia?.(query).matches
}

export function opensAsSheet() {
  return matches(SHEET_QUERY)
}

export function prefersReducedMotion() {
  return matches(REDUCED_MOTION_QUERY)
}

export function matching(media: string) {
  const matches = ref(false)
  if (typeof window === 'undefined' || !window.matchMedia) {
    return matches
  }
  const query = window.matchMedia(media)
  matches.value = query.matches
  const update = (event: MediaQueryListEvent) => {
    matches.value = event.matches
  }
  query.addEventListener('change', update)
  getCurrentScope() && onScopeDispose(() => query.removeEventListener('change', update))
  return matches
}
