// Sets <html>'s scroll padding for an admin bar and gives back the app's own value on release.
export function holdScrollPadding(side: 'top' | 'bottom') {
  const property = `scroll-padding-${side}`
  let own: { value: string, priority: string } | undefined
  let written: string | undefined

  return {
    set(px: number) {
      const style = document.documentElement.style
      if (style.getPropertyValue(property) !== written) {
        own = { value: style.getPropertyValue(property), priority: style.getPropertyPriority(property) }
      }
      written = `${px}px`
      style.setProperty(property, written)
    },
    release() {
      const style = document.documentElement.style
      if (own && style.getPropertyValue(property) === written) {
        own.value ? style.setProperty(property, own.value, own.priority) : style.removeProperty(property)
      }
      own = undefined
      written = undefined
    },
  }
}
