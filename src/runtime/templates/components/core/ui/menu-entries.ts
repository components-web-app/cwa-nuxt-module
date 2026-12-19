// Menu item and group types, with grouping and the wording for a disabled option's alert.
export interface MenuItem {
  label: string
  value?: string
  description?: string
  tone?: 'danger'
  disabled?: boolean
  disabledReason?: string
  reasons?: string[]
  reasonsTitle?: string
  testId?: string
  onSelect?: () => void
  /** @internal */
  dot?: string
  /** @internal */
  icon?: string
  /** @internal */
  count?: number
  /** @internal */
  current?: boolean
}

export interface MenuGroup {
  group: string | null
  items: MenuItem[]
}

export type MenuEntry = MenuItem | MenuGroup

export function menuGroups(entries: MenuEntry[]): MenuGroup[] {
  const groups: MenuGroup[] = []
  let loose: MenuGroup | undefined
  for (const entry of entries) {
    if ('items' in entry) {
      loose = undefined
      entry.items.length && groups.push(entry)
      continue
    }
    if (!loose) {
      loose = { group: null, items: [] }
      groups.push(loose)
    }
    loose.items.push(entry)
  }
  return groups
}

export function disabledReasons(item: MenuItem) {
  if (item.reasons?.length) {
    return item.reasons
  }
  return item.disabledReason ? [item.disabledReason] : []
}

export function disabledTitle(item: MenuItem) {
  if (item.reasonsTitle) {
    return item.reasonsTitle
  }
  const keepsCapital = /^.[A-Z]/.test(item.label)
  return `Can't ${keepsCapital ? item.label : item.label.charAt(0).toLowerCase() + item.label.slice(1)}`
}
