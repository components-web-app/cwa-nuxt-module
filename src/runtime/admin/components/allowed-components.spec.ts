import { afterEach, describe, expect, test, vi } from 'vitest'
import { consola } from 'consola'
import { resolveAllowedComponents } from './allowed-components'

vi.mock('#build/cwa-config', () => ({
  resourcesConfig: {
    Image: { ui: ['CwaComponentImageUiHero', 'CwaComponentImageUiWide'] },
    Title: { ui: ['CwaComponentTitleUiBig'] },
    Text: { ui: [] },
    Faq: { ui: ['CwaComponentFAQUiCompact'] },
  },
}))

const metadata = {
  Image: { resourceName: 'Image', endpoint: '/component/images', isPublishable: false, explicitAllowOnly: false },
  Title: { resourceName: 'Title', endpoint: '/component/titles', isPublishable: false, explicitAllowOnly: false },
  Faq: { resourceName: 'Faq', endpoint: '/component/faqs', isPublishable: false, explicitAllowOnly: false },
  Text: { resourceName: 'Text', endpoint: '/component/texts', isPublishable: false, explicitAllowOnly: false },
}

const getComponentMetadata = vi.fn(async () => metadata)

function captureWarnings() {
  return vi.spyOn(consola, 'warn').mockImplementation(() => undefined)
}

describe('resolveAllowedComponents UI names', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('short names sync as the values a component stores: default as null, a UI as its full name', async () => {
    const warn = captureWarnings()

    expect(await resolveAllowedComponents([{ component: 'Image', ui: ['default', 'Hero'] }], getComponentMetadata)).toEqual({
      allowedComponents: ['/component/images'],
      allowedComponentUi: { '/component/images': { ui: [null, 'CwaComponentImageUiHero'] } },
    })
    expect(warn).not.toHaveBeenCalled()
  })

  test.each([
    ['the primary', 'CwaComponentImage'],
    ['a variant', 'CwaComponentImageUiWide'],
  ])('%s by its full UI name, even beside a short name, syncs nothing and warns', async (_, ui) => {
    const warn = captureWarnings()

    expect(await resolveAllowedComponents(['Text', { component: 'Image', ui: ['Hero', ui] }], getComponentMetadata)).toBeUndefined()
    expect(warn).toHaveBeenCalledExactlyOnceWith(`[CWA] allowedComponents was not synced: Image has no UI named ${ui}. Use a name from CwaComponentUis.Image.`)
  })

  test('a UI in a folder cased differently from its component (FAQ/Faq.vue), which CwaComponentUis gives its whole name, syncs by that name', async () => {
    const warn = captureWarnings()

    expect(await resolveAllowedComponents([{ component: 'Faq', ui: ['CwaComponentFAQUiCompact'] }], getComponentMetadata)).toEqual({
      allowedComponents: ['/component/faqs'],
      allowedComponentUi: { '/component/faqs': { ui: ['CwaComponentFAQUiCompact'] } },
    })
    expect(warn).not.toHaveBeenCalled()
  })

  test('a short name that is not that component\'s UI syncs nothing and warns, as an unknown component name does', async () => {
    const warn = captureWarnings()

    expect(await resolveAllowedComponents([
      'Text',
      { component: 'Title', ui: ['default', 'Hero'] },
    ], getComponentMetadata)).toBeUndefined()
    expect(warn).toHaveBeenCalledExactlyOnceWith('[CWA] allowedComponents was not synced: Title has no UI named Hero. Use a name from CwaComponentUis.Title.')
  })

  test('another component\'s full UI name is not this component\'s UI', async () => {
    const warn = captureWarnings()

    expect(await resolveAllowedComponents([{ component: 'Title', ui: ['CwaComponentImageUiHero'] }], getComponentMetadata)).toBeUndefined()
    expect(warn).toHaveBeenCalledExactlyOnceWith('[CWA] allowedComponents was not synced: Title has no UI named CwaComponentImageUiHero. Use a name from CwaComponentUis.Title.')
  })
})
