// Paints the manager bar's colour below it while the keyboard is up, where Safari leaves the page showing between the bar and the keyboard.

export const COVER_MAX = 110

export interface KeyboardCover {
  place(bar: HTMLElement, spacer: HTMLElement | null | undefined, keyboard: number, shown: boolean): void
  fade(shown: boolean, transition: string): void
  hide(): void
  remove(): void
}

export function keyboardCover(): KeyboardCover {
  let cover: HTMLDivElement | undefined
  let visible = false
  let painted: { html: string, spacer?: HTMLElement, spacerColour: string } | undefined

  function paint(colour: string, spacer: HTMLElement | null | undefined) {
    const html = document.documentElement
    painted ??= { html: html.style.backgroundColor, spacer: spacer ?? undefined, spacerColour: spacer?.style.backgroundColor ?? '' }
    html.style.backgroundColor = colour
    spacer && (spacer.style.backgroundColor = colour)
  }

  function unpaint() {
    if (!painted) {
      return
    }
    document.documentElement.style.backgroundColor = painted.html
    painted.spacer && (painted.spacer.style.backgroundColor = painted.spacerColour)
    painted = undefined
  }

  function create() {
    const element = document.createElement('div')
    element.setAttribute('aria-hidden', 'true')
    element.dataset.cwaKeyboardCover = ''
    element.style.cssText = 'position:absolute;left:0;right:0;pointer-events:none;z-index:2147483000;display:none;transition:opacity 320ms ease-in-out'
    document.body.append(element)
    return element
  }

  function place(bar: HTMLElement, spacer: HTMLElement | null | undefined, keyboard: number, shown: boolean) {
    const colour = getComputedStyle(bar).backgroundColor
    paint(colour, spacer)
    cover ??= create()
    cover.style.display = 'none'
    const top = Math.round(window.scrollY + bar.getBoundingClientRect().bottom - 1)
    const height = Math.min(Math.round(keyboard + 1), COVER_MAX, document.documentElement.scrollHeight - top)
    if (height <= 0) {
      visible = false
      return
    }
    Object.assign(cover.style, { top: `${top}px`, height: `${height}px`, backgroundColor: colour })
    if (!visible) {
      cover.style.opacity = '0'
      cover.style.display = 'block'
      void cover.offsetHeight
    }
    cover.style.display = 'block'
    visible = true
    cover.style.opacity = shown ? '1' : '0'
  }

  function fade(shown: boolean, transition: string) {
    if (cover) {
      cover.style.transition = transition
      cover.style.opacity = shown ? '1' : '0'
    }
  }

  function hide() {
    cover && (cover.style.display = 'none')
    visible = false
    unpaint()
  }

  function remove() {
    hide()
    cover?.remove()
    cover = undefined
  }

  return { place, fade, hide, remove }
}
