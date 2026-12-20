// Words for what is in Trash, where it came from, and why moving or restoring was refused.
import { binRefusal } from '#cwa/api/reports/component-bin'
import type { BinEntry } from '#cwa/api/reports/component-bin'
import { humanise } from '#cwa/admin/settings/log-words'
import { publishRefusal } from '#cwa/storage/stores/error/actions'
import { resourcesConfig } from '#build/cwa-config'

const REFUSALS: Record<string, string> = {
  already_binned: 'It is already in Trash.',
  not_binned: 'It isn\'t in Trash any more.',
  dynamic_position: 'This place is filled from page data, so it can\'t go to Trash.',
  empty_position: 'There is no component here to move to Trash.',
  component_gone: 'Its content no longer exists.',
  group_gone: 'Its old place no longer exists.',
  inside_itself: 'Its old place is now inside the component itself.',
  component_not_allowed: 'Its old place no longer allows this component.',
  ui_not_allowed: 'Its old place no longer allows its UI or style.',
  group_full: 'Its old place is full.',
}

const NEW_PLACE = ['group_gone', 'inside_itself', 'component_not_allowed', 'ui_not_allowed', 'group_full']

export interface TrashRefusal {
  text: string
  newPlace: boolean
  gone: boolean
}

export function trashRefusal(error: unknown): TrashRefusal {
  const { status, reason, detail } = binRefusal(error)
  const gone = status === 404 || reason === 'not_binned'
  const known = reason && Object.hasOwn(REFUSALS, reason) ? REFUSALS[reason] : undefined
  const text = known
    ?? (gone ? REFUSALS.not_binned : undefined)
    ?? (status === 403 ? publishRefusal(reason) : undefined)
    ?? detail
    ?? (status ? `The server answered ${status}.` : 'Check your connection, then try again.')
  return { text: text!, newPlace: !!reason && NEW_PLACE.includes(reason), gone }
}

export function componentTypeName(type: string) {
  return resourcesConfig[type]?.name || humanise(type)
}

export function trashTitle(entry: Pick<BinEntry, 'label' | 'componentType'>) {
  return entry.label?.trim() || (entry.componentType ? componentTypeName(entry.componentType) : 'Component')
}

export function trashOrigin(entry: Pick<BinEntry, 'layout' | 'renderedOn' | 'renderedOnCount'>) {
  if (entry.layout) {
    return `From the layout ${entry.layout.reference}`
  }
  const [page] = entry.renderedOn
  if (!page) {
    return
  }
  const name = page.title?.trim() || page.routePath || 'a page with no title'
  const path = page.routePath && page.routePath !== name ? ` (${page.routePath})` : ''
  const others = entry.renderedOnCount - 1
  return `From ${name}${path}${others > 0 ? ` and ${others} more ${others === 1 ? 'page' : 'pages'}` : ''}`
}
