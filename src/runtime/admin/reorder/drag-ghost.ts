// Builds the see-through copy of a component or list row that follows the pointer while dragging.
const SMALL_PX = 100
const LEFT_OUT = new Set(['script', 'style', 'link', 'meta', 'base', 'source', 'track', 'template', 'noscript'])
const STILLS = new Set(['img', 'video', 'audio', 'canvas', 'iframe', 'object', 'embed'])
const NOT_COPIED = /^(?:id|name|for|form|autofocus|accesskey|on.*|data-cwa-.*)$/

function copyStyle(from: Element, to: HTMLElement) {
  const style = getComputedStyle(from)
  for (const name of Array.from(style)) {
    to.style.setProperty(name, style.getPropertyValue(name))
  }
}

function isCustom(source: Element) {
  return source.hasAttribute('is') || (source instanceof HTMLElement && source.localName.includes('-'))
}

function shallowCopy(source: Element) {
  const copy = isCustom(source) ? document.createElement('div') : source.cloneNode(false) as Element
  if (isCustom(source)) {
    copy.className = source.className
  }
  for (const name of copy.getAttributeNames()) {
    NOT_COPIED.test(name) && copy.removeAttribute(name)
  }
  return copy
}

function naturalSize(source: Element) {
  if (source instanceof HTMLImageElement) {
    return [source.naturalWidth, source.naturalHeight] as const
  }
  if (source instanceof HTMLVideoElement) {
    return [source.videoWidth, source.videoHeight] as const
  }
  return source instanceof HTMLCanvasElement ? [source.width, source.height] as const : [0, 0] as const
}

function stillOf(source: Element) {
  const still = document.createElement('canvas')
  copyStyle(source, still)
  const [width, height] = naturalSize(source)
  if (!width || !height) {
    still.style.backgroundColor = 'rgb(128 128 128 / 0.4)'
    return still
  }
  const box = source.getBoundingClientRect()
  const scale = Math.min(1, Math.max(box.width / width, box.height / height) * devicePixelRatio)
  still.width = Math.ceil(width * scale)
  still.height = Math.ceil(height * scale)
  try {
    still.getContext('2d')?.drawImage(source as CanvasImageSource, 0, 0, still.width, still.height)
  }
  catch {
    return still
  }
  return still
}

function copyOf(source: Node, scrolled: Array<[Element, Element]>): Node | undefined {
  if (source.nodeType === Node.TEXT_NODE) {
    return source.cloneNode()
  }
  if (!(source instanceof Element) || LEFT_OUT.has(source.localName)) {
    return
  }
  if (STILLS.has(source.localName)) {
    return stillOf(source)
  }
  const copy = shallowCopy(source)
  if (isCustom(source)) {
    copyStyle(source, copy as HTMLElement)
  }
  for (const child of source.childNodes) {
    const childCopy = copyOf(child, scrolled)
    childCopy && copy.appendChild(childCopy)
  }
  if (source instanceof HTMLSelectElement) {
    (copy as HTMLSelectElement).selectedIndex = source.selectedIndex
  }
  if (source.scrollLeft || source.scrollTop) {
    scrolled.push([source, copy])
  }
  return copy
}

function colourBehind(element: Element | null) {
  for (let each = element; each; each = each.parentElement) {
    const colour = getComputedStyle(each).backgroundColor
    if (colour && colour !== 'transparent' && !/^rgba\(.*, 0\)$/.test(colour)) {
      return colour
    }
  }
  return 'Canvas'
}

function subgridColumns(element: Element) {
  const own = getComputedStyle(element)
  if (!own.gridTemplateColumns.startsWith('subgrid')) {
    return
  }
  let grid = element.parentElement
  while (grid && getComputedStyle(grid).gridTemplateColumns.startsWith('subgrid')) {
    grid = grid.parentElement
  }
  if (!grid) {
    return
  }
  const { gridTemplateColumns, columnGap } = getComputedStyle(grid)
  const tracks = gridTemplateColumns.split(' ').map(Number.parseFloat)
  tracks[0]! -= Number.parseFloat(own.paddingLeft) || 0
  tracks[tracks.length - 1]! -= Number.parseFloat(own.paddingRight) || 0
  return { columns: tracks.map(track => `${track}px`).join(' '), gap: columnGap }
}

export function createDragGhost(from: HTMLElement[], container: HTMLElement, x: number, y: number) {
  const shown = from.map(element => ({ element, rect: element.getBoundingClientRect() })).filter(({ rect }) => rect.width && rect.height)
  const rects = shown.map(({ rect }) => rect)
  const left = Math.min(...rects.map(rect => rect.left))
  const top = Math.min(...rects.map(rect => rect.top))
  const width = Math.max(...rects.map(rect => rect.right)) - left
  const height = Math.max(...rects.map(rect => rect.bottom)) - top
  const grabbed = { x: Math.max(0, Math.min(x - left, width)), y: Math.max(0, Math.min(y - top, height)) }
  const parent = shown[0]?.element.parentElement ?? null
  const scrolled: Array<[Element, Element]> = []

  let content: Node = document.createDocumentFragment()
  for (const { element, rect } of shown) {
    const copy = copyOf(element, scrolled) as HTMLElement
    const placed = {
      'position': 'absolute',
      'inset': 'auto',
      'left': `${rect.left - left}px`,
      'top': `${rect.top - top}px`,
      'width': `${rect.width}px`,
      'height': `${rect.height}px`,
      'min-width': '0',
      'min-height': '0',
      'max-width': 'none',
      'max-height': 'none',
      'margin': '0',
      'box-sizing': 'border-box',
      'transform': 'none',
      'translate': 'none',
      'scale': 'none',
      'rotate': 'none',
    }
    for (const [name, value] of Object.entries(placed)) {
      copy.style.setProperty(name, value, 'important')
    }
    const subgrid = subgridColumns(element)
    if (subgrid) {
      copy.style.gridTemplateColumns = subgrid.columns
      copy.style.columnGap = subgrid.gap
    }
    content.appendChild(copy)
  }
  for (let each = parent; each && each !== container && each !== document.body; each = each.parentElement) {
    const around = shallowCopy(each) as HTMLElement
    around.style.setProperty('display', 'contents', 'important')
    around.appendChild(content)
    content = around
  }

  const ghost = document.createElement('div')
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  ghost.setAttribute('data-cwa-drag-ghost', height < SMALL_PX ? 'small' : '')
  ghost.dataset.testid = 'drag-ghost'
  ghost.style.width = `${width}px`
  ghost.style.height = `${height}px`
  ghost.style.backgroundColor = colourBehind(parent)
  ghost.appendChild(content)
  container.appendChild(ghost)
  for (const [source, copy] of scrolled) {
    copy.scrollTo({ left: source.scrollLeft, top: source.scrollTop, behavior: 'instant' })
  }

  return {
    moveTo: (toX: number, toY: number) => {
      ghost.style.translate = `${toX - grabbed.x}px ${toY - grabbed.y}px`
    },
    remove: () => ghost.remove(),
  }
}
