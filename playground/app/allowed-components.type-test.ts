import type { CwaAllowedComponent } from '#cwa/types'
import { CwaComponentStyles, CwaComponentUis, definePageMeta } from '#imports'

export const byConstant: CwaAllowedComponent[] = [
  { component: 'HtmlContent', ui: [CwaComponentUis.HtmlContent.default, CwaComponentUis.HtmlContent.AltHtmlContent] },
]

export const byShortName: CwaAllowedComponent[] = [
  { component: 'HtmlContent', ui: ['default', 'AltHtmlContent'] },
  { component: 'UiComponent', ui: [CwaComponentUis.UiComponent.JournalPageLayout] },
]

export const byStyle: CwaAllowedComponent[] = [
  { component: 'HtmlContent', styles: Object.values(CwaComponentStyles.HtmlContent) },
]

export const misspelt: CwaAllowedComponent[] = [
  {
    component: 'HtmlContent',
    ui: [
      // @ts-expect-error a UI the component does not have
      'AltHtmlContnet',
    ],
  },
]

export const byCollectionIri: CwaAllowedComponent[] = [
  // @ts-expect-error a collection IRI, not a component name
  '/component/html_contents',
]

export const anotherComponentsUi: CwaAllowedComponent[] = [
  {
    component: 'UiComponent',
    ui: [
      // @ts-expect-error another component's UI
      'AltHtmlContent',
    ],
  },
]

definePageMeta({
  cwa: {
    // @ts-expect-error disabled is removed, a page outside CWA needs no meta
    disabled: true,
  },
})

definePageMeta({
  cwa: {
    // @ts-expect-error staticLayout is removed, the layout is named by its reference with layout
    staticLayout: 'CwaLayoutPrimary',
  },
})
