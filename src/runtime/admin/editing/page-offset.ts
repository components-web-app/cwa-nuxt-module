// Where the page's top left is on screen, so outlines drawn over the page measure against whichever element scrolls it.
let scroller: HTMLElement | undefined

export function setPageScroller(element: HTMLElement | undefined) {
  scroller = element
}

export function pageScroller() {
  return scroller
}

export function pageOffset() {
  if (scroller) {
    const box = scroller.getBoundingClientRect()
    return { x: scroller.scrollLeft - box.left, y: scroller.scrollTop - box.top }
  }
  return {
    x: Math.max(document.body.scrollLeft, document.documentElement.scrollLeft),
    y: Math.max(document.body.scrollTop, document.documentElement.scrollTop),
  }
}

export function pageSize() {
  if (scroller) {
    return { width: scroller.scrollWidth, height: scroller.scrollHeight }
  }
  return {
    width: Math.max(window.innerWidth, document.body.clientWidth),
    height: Math.max(window.innerHeight, document.body.clientHeight),
  }
}
