// Fits the admin quick links into the bar and remembers the last site page for View site.
import type Cwa from '#cwa/cwa'

export function fitTopBar(widths: number[], available: number, { active, more }: { active: number, more: number }) {
  const all = widths.map((_, index) => index)
  const total = widths.reduce((sum, width) => sum + width, 0)
  if (total <= available) {
    return { shown: all, overflow: [] }
  }
  const room = available - more
  const shown: number[] = []
  let used = 0
  for (const index of all) {
    if (used + widths[index]! > room) {
      break
    }
    shown.push(index)
    used += widths[index]!
  }
  if (active >= 0 && !shown.includes(active)) {
    while (shown.length && used + widths[active]! > room) {
      used -= widths[shown.pop()!]!
    }
    if (used + widths[active]! <= room) {
      shown.push(active)
    }
  }
  return { shown, overflow: all.filter(index => !shown.includes(index)) }
}

export function currentArea(items: { id: string, path: string }[], path: string) {
  return items.find(item => path === item.path || path.startsWith(`${item.path}/`))?.id
}

export function bottomBar<T>(items: T[]) {
  return { shown: items.slice(0, 3), more: items.slice(3) }
}

function sitePathOf($cwa: Cwa) {
  return $cwa.services.get('sitePath', () => ({ path: '/' }))
}

export function rememberSitePath($cwa: Cwa, path: string) {
  sitePathOf($cwa).path = path
}

export function sitePath($cwa: Cwa) {
  return sitePathOf($cwa).path
}
