import { effectScope, shallowReadonly, shallowRef, watch } from 'vue'
import type { EffectScope, Ref } from 'vue'
import type Cwa from '#cwa/cwa'

export type MoveFrom = { componentPosition: string } | { pageData: string, property: string }

export interface CloneMove {
  positionIri: string
  fromLayout: boolean
  from: MoveFrom
}

export interface CloneOrigin {
  positionIri?: string
  excerpt?: string
}

export interface CloneSource extends CloneOrigin {
  iri: string
  name?: string
  move?: CloneMove
}

export interface CloneMode {
  source: Readonly<Ref<CloneSource | undefined>>
  placed: Readonly<Ref<string | undefined>>
  target: Readonly<Ref<readonly HTMLElement[] | undefined>>
  setTarget: (elements?: readonly HTMLElement[]) => void
  start: (iri: string, name?: string, move?: CloneMove, origin?: CloneOrigin) => void
  end: () => void
  showPlaced: (positionIri: string) => void
}

export const PLACED_FLASH_MS = 1500

const EXCERPT_LENGTH = 24
const PLACEHOLDER = '[data-testid="edit-placeholder"]'

function textOf(node: Node) {
  const text = (node as HTMLElement).innerText ?? node.textContent ?? ''
  if (!(node instanceof Element)) {
    return text
  }
  if (node.matches(PLACEHOLDER)) {
    return ''
  }
  return [...node.querySelectorAll<HTMLElement>(PLACEHOLDER)].reduce((rest, placeholder) => rest.replace(placeholder.innerText, ''), text)
}

export function excerptOf(elements: readonly Node[]): string | undefined {
  const text = elements.map(textOf).join(' ').replace(/\s+/g, ' ').trim()
  if (!text) {
    return
  }
  if (text.length <= EXCERPT_LENGTH) {
    return text
  }
  const cut = text.slice(0, EXCERPT_LENGTH)
  const space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`
}

const cloneModes = new WeakMap<Cwa, CloneMode>()

function isDialogOpen() {
  return !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [aria-modal="true"]')
}

function createCloneMode($cwa: Cwa): CloneMode {
  const source = shallowRef<CloneSource | undefined>()
  const placed = shallowRef<string | undefined>()
  const target = shallowRef<readonly HTMLElement[] | undefined>()
  let placedTimer: ReturnType<typeof setTimeout> | undefined
  let scope: EffectScope | undefined

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || isDialogOpen()) {
      return
    }
    end()
  }

  function stopListening() {
    target.value = undefined
    scope?.stop()
    scope = undefined
    window.removeEventListener('keydown', onKeydown)
  }

  function clearPlaced() {
    clearTimeout(placedTimer)
    placed.value = undefined
  }

  function showPlaced(positionIri: string) {
    clearPlaced()
    placed.value = positionIri
    placedTimer = setTimeout(clearPlaced, PLACED_FLASH_MS)
  }

  function start(iri: string, name?: string, move?: CloneMove, origin: CloneOrigin = {}) {
    stopListening()
    clearPlaced()
    source.value = move ? { iri, name, ...origin, move } : { iri, name, ...origin }
    scope = effectScope(true)
    scope.run(() => {
      watch(() => $cwa.admin.isEditing, (isEditing) => {
        if (!isEditing) {
          end()
        }
      })
      watch(() => $cwa.auth.user, (user) => {
        if (!user) {
          end()
        }
      })
    })
    window.addEventListener('keydown', onKeydown)
  }

  function end() {
    stopListening()
    source.value = undefined
  }

  return {
    source: shallowReadonly(source),
    placed: shallowReadonly(placed),
    target: shallowReadonly(target),
    setTarget: (elements) => {
      target.value = elements
    },
    start,
    end,
    showPlaced,
  }
}

export function useCloneMode($cwa: Cwa): CloneMode {
  let mode = cloneModes.get($cwa)
  if (!mode) {
    mode = createCloneMode($cwa)
    cloneModes.set($cwa, mode)
  }
  return mode
}
