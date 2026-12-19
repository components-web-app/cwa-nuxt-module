// The extension area shape, its route names, the pages a user's roles can open and their groups.
export interface CwaExtensionAreaPage {
  path: string
  label: string
  role: string
  group?: string
}

export interface CwaExtensionArea {
  segment: string
  label: string
  description?: string
  icon?: string
  topBar?: boolean
  pages: CwaExtensionAreaPage[]
}

export type CwaExtensionCounts = Record<string, number | undefined>

export interface CwaExtensionCountsModule {
  default: () => CwaExtensionCounts | { readonly value: CwaExtensionCounts } | (() => CwaExtensionCounts)
}

export interface CwaExtensionAreaSection {
  label: string
  pages: CwaExtensionAreaPage[]
}

export function extensionRouteName(segment: string, page?: string) {
  return `_cwa-${page ? `${segment}/${page}` : segment}`.replace(/\//g, '-')
}

export function openablePages(area: CwaExtensionArea, hasRole: (role: string) => boolean) {
  return area.pages.filter(page => hasRole(page.role))
}

export function areaSections(pages: CwaExtensionAreaPage[]): CwaExtensionAreaSection[] {
  const sections: CwaExtensionAreaSection[] = []
  const groups = new Map<string, CwaExtensionAreaSection>()
  for (const page of pages) {
    const group = page.group === undefined ? undefined : groups.get(page.group)
    if (group) {
      group.pages.push(page)
      continue
    }
    const section = { label: page.group ?? page.label, pages: [page] }
    sections.push(section)
    page.group !== undefined && groups.set(page.group, section)
  }
  return groups.size ? sections : []
}
