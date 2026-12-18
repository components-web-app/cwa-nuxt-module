// Tells whether the first painted background behind an element is light or dark.

export type BackgroundTone = 'light' | 'dark'

function luminance(colour: string) {
  const channels = colour.match(/[\d.]+/g)?.map(Number)
  if (!channels || channels.length < 3 || channels[3] === 0) {
    return
  }
  const [r, g, b] = channels.slice(0, 3).map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function toneBehind(element: Element | undefined, read: (element: Element) => string = each => getComputedStyle(each).backgroundColor): BackgroundTone {
  for (let each: Element | null | undefined = element instanceof Element ? element : undefined; each; each = each.parentElement) {
    const value = luminance(read(each))
    if (value !== undefined) {
      return value > 0.18 ? 'light' : 'dark'
    }
  }
  return 'light'
}
