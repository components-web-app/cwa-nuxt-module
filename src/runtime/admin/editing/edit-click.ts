// Decides what a click in edit mode does: ignore it, select, place a clone, or open the link menu.
export function isKeyboardClick(event: MouseEvent) {
  return !event.detail || (event as PointerEvent).pointerType === ''
}

export type EditClick = 'ignore' | 'select' | 'place' | 'link'

export interface EditClickState {
  pressedElsewhere: boolean
  populating: boolean
  link: boolean
  keyboard: boolean
  cloning: boolean
}

export function decideEditClick({ pressedElsewhere, populating, link, keyboard, cloning }: EditClickState): EditClick {
  if (pressedElsewhere && !populating && !(link && keyboard)) {
    return 'ignore'
  }
  if (cloning) {
    return 'place'
  }
  return link ? 'link' : 'select'
}

export type PageFieldClick = 'none' | 'link' | 'open'

export interface PageFieldClickState {
  ownControl: boolean
  link: boolean
  keyboard: boolean
  selectingText: boolean
  pressedElsewhere: boolean
}

export function decidePageFieldClick({ ownControl, link, keyboard, selectingText, pressedElsewhere }: PageFieldClickState): PageFieldClick {
  if (ownControl || (!keyboard && (selectingText || pressedElsewhere))) {
    return 'none'
  }
  return link ? 'link' : 'open'
}
