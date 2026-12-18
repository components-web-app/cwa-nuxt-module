// Where the page's top left is on screen and how large it is, for outlines drawn over the page.
export function pageOffset() {
  return {
    x: Math.max(document.body.scrollLeft, document.documentElement.scrollLeft),
    y: Math.max(document.body.scrollTop, document.documentElement.scrollTop),
  }
}

export function pageSize() {
  return {
    width: Math.max(window.innerWidth, document.body.clientWidth),
    height: Math.max(window.innerHeight, document.body.clientHeight),
  }
}
