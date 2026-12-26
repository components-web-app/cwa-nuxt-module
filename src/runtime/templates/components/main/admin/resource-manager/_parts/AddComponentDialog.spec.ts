// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { fieldExplanation } from '../../../../../../../../test/utils/field-info'
import { reactive, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { axe } from '../../../../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../../../../test/utils/focus-ring'
import { shownColour, shownFill } from '../../../../../../../../test/utils/kit-css'
import { contrastRatio, resolveKitColour } from '../../../../../../../../src/tailwind/kit-tokens'
import { registerInstance } from '#cwa/admin/editing/manageable-instances'
import { announceKey } from '#cwa/templates/components/core/ui/field-keys'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import type { KitColour } from '../../../../../../../../src/tailwind/kit-tokens'
import { CwaServices } from '#cwa/cwa-services'
import { fakeAdmin } from '../../../../../../../../test/utils/fake-admin'

const { dynamicOptions, cwaState, cwaConfig } = vi.hoisted(() => ({
  dynamicOptions: {
    getTypeOptions: vi.fn(),
    getPropertyOptions: vi.fn(),
  },
  cwaState: { cwa: null as any, announce: null as any },
  cwaConfig: {
    resourcesConfig: {} as Record<string, any>,
    uiConfig: {} as Record<string, any>,
  },
}))

vi.mock('#build/cwa-config', () => cwaConfig)

vi.mock('#cwa/templates/components/main/admin/resource-manager/_parts/dynamic-position-select-options', () => ({
  useDynamicPositionSelectOptions: () => dynamicOptions,
}))

vi.mock('#build/cwa-admin-resources', () => ({
  adminResourceIcons: {
    'lucide:component': '<svg data-cwa-admin-icon data-icon="component"></svg>',
    'lucide:letter-text': '<svg data-cwa-admin-icon data-icon="letter-text"></svg>',
    'lucide:image': '<svg data-cwa-admin-icon data-icon="image"></svg>',
    'lucide:panel-top': '<svg data-cwa-admin-icon data-icon="panel-top"></svg>',
    'skeleton:hero': '<svg data-cwa-admin-icon data-icon="skeleton-hero"></svg>',
  },
  adminResources: {
    HtmlContent: {
      icon: 'lucide:letter-text',
      group: 'Text',
      description: 'Paragraphs & links. See the guide for h2.',
      descriptionHtml: '<p>Paragraphs &amp; <strong>links</strong>.</p><p>See <a href="https://example.com/rich" target="_blank" rel="noopener noreferrer">the guide</a> for <code>h2</code>.</p>',
    },
    Image: { icon: 'lucide:image', group: 'Media', description: 'One image with alt text', descriptionHtml: '<p>One image with alt text</p>' },
    Hero: { icon: 'lucide:panel-top', skeleton: 'skeleton:hero', group: 'Layout', image: '/hero.webp', description: 'Title, subtitle and image', descriptionHtml: '<p>Title, subtitle and image</p>' },
    Map: { group: 'Media' },
  },
}))

const { useCwa } = vi.hoisted(() => ({
  useCwa: vi.fn(() => cwaState.cwa),
}))

mockNuxtImport('useCwa', () => useCwa)

enableAutoUnmount(afterEach)

const GROUP = '/_/component_groups/main'

const componentMetadata = {
  HtmlContent: { resourceName: 'HtmlContent', endpoint: '/component/html_contents', isPublishable: true, explicitAllowOnly: false },
  Image: { resourceName: 'Image', endpoint: '/component/images', isPublishable: false, explicitAllowOnly: false },
  Hero: { resourceName: 'Hero', endpoint: '/component/heroes', isPublishable: true, explicitAllowOnly: false },
  Map: { resourceName: 'Map', endpoint: '/component/maps', isPublishable: false, explicitAllowOnly: true },
  Spacer: { resourceName: 'Spacer', endpoint: '/component/spacers', isPublishable: false, explicitAllowOnly: false },
  NoFrontEnd: { resourceName: 'NoFrontEnd', endpoint: '/component/no_front_ends', isPublishable: false, explicitAllowOnly: false },
  ComponentPosition: { resourceName: 'ComponentPosition', endpoint: '/_/component_positions', isPublishable: false, explicitAllowOnly: false },
}

const resourcesConfig = {
  HtmlContent: { name: 'Rich text', ui: ['CwaComponentHtmlContentUiAltHtmlContent'] },
  Image: { name: 'Image', instantAdd: true },
  Hero: { name: 'Hero section', defaultData: { title: 'New hero' } },
  Map: { name: 'Map location' },
  Spacer: { name: 'Spacer' },
  ComponentPosition: { name: 'Position', instantAdd: true },
}

function makeCwa() {
  const store = reactive<Record<string, any>>({
    [GROUP]: { data: { '@id': GROUP, 'reference': 'Main content_/_/pages/home', 'componentPositions': ['/_/component_positions/1', '/_/component_positions/2', '/_/component_positions/3'] } },
    '/_/component_positions/1': { data: { component: '/component/images/1' } },
    '/_/component_positions/2': { data: { component: '/component/images/2' } },
    '/_/component_positions/3': { data: { component: '/component/html_contents/3' } },
    '/component/images/1': { data: { '@type': 'Image' } },
    '/component/html_contents/3': { data: { '@type': 'HtmlContent' } },
  })
  const addResourceEvent = ref<any>(undefined)
  const newResource = ref<any>(undefined)
  const { admin, events } = fakeAdmin()
  return {
    services: new CwaServices(),
    events,
    store,
    getComponentMetadata: vi.fn(async () => componentMetadata),
    getApiDocumentation: vi.fn(async () => undefined),
    resourcesManager: {
      addResourceEvent,
      clearAddResource: vi.fn(() => {
        addResourceEvent.value = undefined
      }),
      setAddResourceEventResource: vi.fn(),
      addResourceAction: vi.fn(async () => ({ '@id': '/component/images/new' })),
      clearAddResourceEventResource: vi.fn(),
    },
    resources: {
      newResource,
      isDynamicPage: ref(false),
      pageData: ref({ data: { '@type': 'BlogArticleData' } }),
      getOrderedPositionsForGroup: vi.fn((iri: string) => store[iri]?.data.componentPositions),
      getResource: vi.fn((iri: string) => ({ get value() { return store[iri] } })),
      findAllPublishableIris: vi.fn((iri: string) => iri === '/component/images/1' ? [iri, '/component/images/1-draft'] : [iri]),
    },
    admin: {
      ...admin,
      resourceStackManager: {
        isEditingLayout: ref(false),
        resourceStack: ref([
          { iri: '/component/html_contents/3', displayName: 'Rich text', domElements: ref([]) },
          { iri: '/_/component_positions/3', displayName: 'Position', domElements: ref([]) },
          { iri: GROUP, displayName: 'Group', domElements: ref([]), resourceOps: undefined as { hideComponentSearch: boolean } | undefined },
        ]),
      },
    },
  }
}

async function mountDialog() {
  const { default: AddComponentDialog } = await import('./AddComponentDialog.vue')
  return mount(AddComponentDialog, {
    attachTo: document.body,
    global: { provide: { [announceKey as symbol]: cwaState.announce = vi.fn() }, components: { CwaComponentHtmlContent: { template: '<div />' }, CwaComponentHtmlContentUiAltHtmlContent: { template: '<div />' } } },
  })
}

async function openDialog(event: Record<string, unknown> = {}) {
  cwaState.cwa.resourcesManager.addResourceEvent.value = { targetIri: '/component/html_contents/3', addAfter: true, closest: { group: GROUP, position: '/_/component_positions/3' }, ...event }
  await flushPromises()
}

const dialog = () => document.querySelector<HTMLElement>('[data-testid="dialog"]')
const q = <T extends HTMLElement = HTMLElement>(selector: string) => dialog()?.querySelector<T>(selector) ?? null
const qa = (selector: string) => [...(dialog()?.querySelectorAll<HTMLElement>(selector) ?? [])]
const search = () => q<HTMLInputElement>('[data-testid="combobox-input"]')!
const optionValues = () => qa('[role="option"]').map(option => option.dataset.value)
const sectionLabels = () => qa('[data-testid="combobox-section"]').map(section => document.getElementById(section.getAttribute('aria-labelledby')!)!.textContent!.trim())
const chipValues = () => qa('[data-testid="add-component-chip"]').map(chip => chip.dataset.value)
const add = () => q<HTMLButtonElement>('[data-testid="add-component-add"]')!
const announcer = () => q('[data-testid="dialog-announcer"]')!.textContent

function shown(element: HTMLElement | null) {
  const copy = element!.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.cwa\\:sr-only').forEach(hidden => hidden.remove())
  return copy.textContent?.replace(/\s+/g, ' ').trim()
}

async function type(value: string) {
  search().value = value
  search().dispatchEvent(new Event('input'))
  await flushPromises()
}

async function key(target: HTMLElement, name: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }))
  await flushPromises()
}

async function choose(value: string) {
  qa('[role="option"]').find(option => option.dataset.value === value)!.click()
  await flushPromises()
}

async function pick(testId: string, label: string) {
  const trigger = q(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flushPromises()
  const option = [...document.querySelectorAll<HTMLElement>('[data-testid="select-menu"] [role="option"]')].find(item => item.textContent?.includes(label))!
  option.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  option.click()
  await flushPromises()
}

describe('the add component dialog (#461)', () => {
  beforeAll(async () => {
    await import('./AddComponentDialog.vue')
  }, 30_000)

  beforeEach(() => {
    vi.clearAllMocks()
    cwaState.cwa = makeCwa()
    dynamicOptions.getTypeOptions.mockResolvedValue([{ label: 'Blog articles', value: 'App\\Entity\\BlogArticleData' }])
    dynamicOptions.getPropertyOptions.mockResolvedValue([{ label: 'Hero image', value: 'heroImage' }])
    cwaConfig.resourcesConfig = resourcesConfig
    cwaConfig.uiConfig = {}
  })

  test('stays a centred dialog, as a picker, not a slide-over', async () => {
    await mountDialog()
    await openDialog()

    expect(dialog()!.dataset.placement).toBe('center')
  })

  describe('loading the available components', () => {
    test('shows an error instead of the list when the components cannot be loaded', async () => {
      cwaState.cwa.getComponentMetadata.mockRejectedValueOnce(new Error('Failed to fetch'))
      await mountDialog()

      await openDialog()

      expect(q('[data-testid="dialog-body"]')!.getAttribute('aria-busy')).toBeNull()
      expect(q('[data-testid="add-component-error"]')!.textContent).toContain('Could not load the available components')
    })

    test('loads the components when opened again after a failure', async () => {
      cwaState.cwa.getComponentMetadata.mockRejectedValueOnce(new Error('Failed to fetch'))
      await mountDialog()

      await openDialog()
      cwaState.cwa.resourcesManager.addResourceEvent.value = undefined
      await flushPromises()
      await openDialog()

      expect(q('[data-testid="add-component-error"]')).toBeNull()
      expect(optionValues()).toContain('Hero')
    })

    test('lists the components from the API docs already loaded, on every open, without fetching them again (#694)', async () => {
      cwaState.cwa.getComponentMetadata.mockImplementation((refresh?: boolean) => refresh ? new Promise(() => {}) : Promise.resolve(componentMetadata))
      await mountDialog()

      for (const _ of [1, 2]) {
        await openDialog()
        expect(q('[data-testid="dialog-body"]')!.getAttribute('aria-busy')).toBeNull()
        expect(optionValues()).toContain('Hero')
        cwaState.cwa.resourcesManager.addResourceEvent.value = undefined
        await flushPromises()
      }
      expect(cwaState.cwa.getComponentMetadata).toHaveBeenCalledTimes(2)
    })

    test('shows the spinner again while a reopened dialog loads', async () => {
      await mountDialog()
      await openDialog()
      cwaState.cwa.resourcesManager.addResourceEvent.value = undefined
      await flushPromises()
      cwaState.cwa.getComponentMetadata.mockReturnValueOnce(new Promise(() => {}))

      await openDialog()

      expect(q('[data-testid="dialog-body"]')!.getAttribute('aria-busy')).toBe('true')
    })
  })

  describe('the list', () => {
    test('is titled Add a component, says nothing about where it adds, and focuses the search', async () => {
      await mountDialog()
      await openDialog()

      expect(document.getElementById(dialog()!.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Add a component')
      expect(dialog()!.textContent).not.toContain('Main content')
      expect(dialog()!.textContent).not.toMatch(/\bafter\b/)
      expect(document.activeElement).toBe(search())
    })

    test('the components already in the group are chips, and are still in the list below', async () => {
      await mountDialog()
      await openDialog()

      expect(chipValues()).toEqual(['Image', 'HtmlContent'])
      expect(qa('[data-testid="add-component-chip"]').every(chip => drawsFocusRing([...chip.classList]))).toBe(true)
      expect(document.getElementById(q('[data-testid="add-component-quick"]')!.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Already in this group')
      const image = qa('[data-testid="add-component-chip"]')[0]!
      expect(image.textContent).not.toContain('here')
      expect(image.hasAttribute('aria-describedby')).toBe(false)
      expect(optionValues()).toContain('Image')
      expect(optionValues()).toContain('HtmlContent')
      const imageRow = qa('[role="option"]').find(option => option.dataset.value === 'Image')!
      expect(shown(imageRow)).not.toContain('here')
      expect(document.getElementById(imageRow.getAttribute('aria-describedby')!)!.textContent).toBe('One image with alt text, Media')
    })

    test('the chips are left out when the group is empty', async () => {
      cwaState.cwa.store[GROUP].data.componentPositions = []
      await mountDialog()
      await openDialog({ targetIri: GROUP })

      expect(q('[data-testid="add-component-quick"]')).toBeNull()
      expect(optionValues()).toContain('Image')
    })

    test('sections are the configured groups A to Z, then Other, then Dynamic on a page data page', async () => {
      cwaState.cwa.resources.isDynamicPage.value = true
      await mountDialog()
      await openDialog()

      expect(sectionLabels()).toEqual(['Layout', 'Media', 'Text', 'Other', 'Dynamic'])
      expect(optionValues()).toEqual(['Hero', 'Image', 'HtmlContent', 'Spacer', 'ComponentPosition'])
      const dynamic = qa('[role="option"]').at(-1)!
      expect(document.getElementById(dynamic.getAttribute('aria-describedby')!)!.textContent).toBe('Changes per blog article: each blog article picks what shows here, Dynamic')
    })

    test('Dynamic is not offered when editing the layout', async () => {
      cwaState.cwa.resources.isDynamicPage.value = true
      cwaState.cwa.admin.resourceStackManager.isEditingLayout.value = true
      await mountDialog()
      await openDialog()

      expect(sectionLabels()).not.toContain('Dynamic')
      expect(cwaState.cwa.getComponentMetadata).toHaveBeenCalledWith(false, false)
    })

    test('components the group does not allow and components with no front end are never listed', async () => {
      await mountDialog()
      await openDialog()

      expect(optionValues()).not.toContain('Map')
      expect(optionValues()).not.toContain('NoFrontEnd')
    })

    test('a group listing allowed components offers only those', async () => {
      cwaState.cwa.store[GROUP].data.allowedComponents = ['/component/heroes', '/component/maps']
      await mountDialog()
      await openDialog()

      expect(chipValues()).toEqual([])
      expect(optionValues()).toEqual(['Hero', 'Map'])
    })

    test('every row starts with one fixed-size visual: a skeleton, an icon or the generic icon, never the preview image', async () => {
      cwaState.cwa.store[GROUP].data.componentPositions = []
      await mountDialog()
      await openDialog({ targetIri: GROUP })

      const leads = Object.fromEntries(qa('[role="option"]').map(option => [option.dataset.value, option.querySelector<HTMLElement>('[data-lead]')!]))
      expect(leads.Hero!.dataset.lead).toBe('skeleton')
      expect(leads.Hero!.innerHTML).toContain('data-icon="skeleton-hero"')
      expect(q('[role="option"] img')).toBeNull()
      expect(leads.Image!.innerHTML).toContain('data-icon="image"')
      expect(leads.Spacer!.innerHTML).toContain('data-icon="component"')
      expect(new Set(qa('[role="option"]').map(option => option.querySelector('[data-lead]')!.parentElement!.className)).size).toBe(1)
    })

    test('a row shows its description as plain text, never its Markdown\'s link or code', async () => {
      await mountDialog()
      await openDialog()
      await type('rich')

      const rich = qa('[role="option"]').find(option => option.dataset.value === 'HtmlContent')!
      expect(shown(rich)).toContain('Paragraphs & links. See the guide for h2.')
      expect(rich.querySelector('a, code, strong, p')).toBeNull()
    })

    test('a search matches the plain text of a description', async () => {
      await mountDialog()
      await openDialog()
      await type('the guide')

      expect(optionValues()).toEqual(['HtmlContent'])
    })
  })

  describe('searching', () => {
    test('hides the chips, lists in-group matches once without their count, and ranks names first', async () => {
      await mountDialog()
      await openDialog()

      await type('i')

      expect(q('[data-testid="add-component-quick"]')).toBeNull()
      expect(optionValues()).toEqual(['Image', 'Hero', 'HtmlContent'])
      const image = qa('[role="option"]')[0]!
      expect(shown(image)).not.toContain('here')
      expect(document.getElementById(image.getAttribute('aria-describedby')!)!.textContent).toBe('One image with alt text, Media')
    })

    test('typing a name lists it first without highlighting any row, and Down highlights it', async () => {
      await mountDialog()
      await openDialog()

      await type('text')

      expect(optionValues()[0]).toBe('HtmlContent')
      expect(search().hasAttribute('aria-activedescendant')).toBe(false)
      expect(qa('[role="option"][data-highlighted]')).toHaveLength(0)
      await key(search(), 'ArrowDown')
      expect(search().getAttribute('aria-activedescendant')).toBe(qa('[role="option"]')[0]!.id)
    })

    test('no match says so on one line with the trimmed term and no quotes', async () => {
      await mountDialog()
      await openDialog()

      await type('  gal   lery ')

      expect(shown(q('[data-testid="add-component-none"] span'))).toBe('No component called gal lery')
      expect(q('[data-testid="add-component-none"] b')!.textContent).toBe('gal lery')
      expect(q('[data-testid="add-component-clear"]')!.textContent!.trim()).toBe('Clear search')
    })

    test('a match only on a component the group does not allow says it is not allowed here', async () => {
      await mountDialog()
      await openDialog()

      await type('map')

      expect(shown(q('[data-testid="add-component-none"] span'))).toBe('Map location isn\'t allowed here')
    })

    test('Clear search empties the search and puts focus back in it', async () => {
      await mountDialog()
      await openDialog()
      await type('zzz')

      q<HTMLButtonElement>('[data-testid="add-component-clear"]')!.click()
      await flushPromises()

      expect(search().value).toBe('')
      expect(chipValues()).toEqual(['Image', 'HtmlContent'])
      expect(document.activeElement).toBe(search())
    })

    test('Escape clears the search first, then a second Escape closes the dialog', async () => {
      await mountDialog()
      await openDialog()
      await type('hero')

      await key(search(), 'Escape')
      expect(search().value).toBe('')
      expect(cwaState.cwa.resourcesManager.clearAddResource).not.toHaveBeenCalled()

      await key(search(), 'Escape')
      expect(cwaState.cwa.resourcesManager.clearAddResource).toHaveBeenCalled()
    })
  })

  describe('the detail sub-view', () => {
    test('a click opens it with the name, image, description and where it adds, and Add has focus', async () => {
      await mountDialog()
      await openDialog()

      await choose('Hero')

      const view = q('[data-testid="sub-view"]')!
      expect(document.getElementById(view.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Hero section')
      expect(q('[data-testid="sub-view-back"]')!.getAttribute('aria-label')).toBe('Back to Components')
      expect(q<HTMLImageElement>('[data-testid="add-component-image"]')!.getAttribute('src')).toBe('/hero.webp')
      expect(q<HTMLImageElement>('[data-testid="add-component-image"]')!.alt).toBe('Preview of Hero section')
      expect(shown(q('[data-testid="add-component-description"]'))).toBe('Title, subtitle and image')
      expect(document.activeElement).toBe(add())
      expect(q('[data-testid="sub-view-main"]')!.hidden).toBe(true)
      expect(announcer()).toBe('Hero section. Adding after Rich text.')
    })

    test('the description is its Markdown\'s HTML, with links in the kit link look and code in the kit mono look, readable in both themes', async () => {
      await mountDialog()
      await openDialog()

      await choose('HtmlContent')

      const description = q('[data-testid="add-component-description"]')!
      expect(description.querySelectorAll('p')).toHaveLength(2)
      expect(description.querySelector('strong')!.textContent).toBe('links')
      const link = description.querySelector('a')!
      expect(link.getAttribute('href')).toBe('https://example.com/rich')
      expect(link.target).toBe('_blank')
      expect(link.rel).toBe('noopener noreferrer')
      const code = description.querySelector('code')!
      expect(shownColour(link)).toBe('accent-fg')
      expect(shownColour(code)).toBe('fg')
      expect(shownFill(code)).toBe('field')
      expect(description.className).toContain('cwa:[&_code]:font-mono')
      expect(description.className).toContain('cwa:[&_a]:underline')
      expect(description.className).toContain('cwa:[&_a:focus-visible]:outline-accent-fg')
      const surface = shownFill(description.closest('[role="dialog"]')!) as KitColour
      for (const theme of ['dark', 'light'] as const) {
        expect(contrastRatio(resolveKitColour(shownColour(link) as KitColour, theme), resolveKitColour(surface, theme))).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(resolveKitColour(shownColour(description.querySelector('p')!) as KitColour, theme), resolveKitColour(surface, theme))).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(resolveKitColour(shownColour(code) as KitColour, theme), resolveKitColour(shownFill(code) as KitColour, theme))).toBeGreaterThanOrEqual(4.5)
      }
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('a component with neither image nor description is just its name, where it adds and Add', async () => {
      await mountDialog()
      await openDialog()

      await choose('Spacer')

      expect(q('[data-testid="add-component-image"]')).toBeNull()
      expect(q('[data-testid="add-component-description"]')).toBeNull()
      expect(q('[data-testid="add-component-ui"]')).toBeNull()
      expect(q('[data-testid="add-component-style"]')).toBeNull()
    })

    test('where it adds is an info box last in the detail, just before Add, announced, and never names the group (#533, #534)', async () => {
      await mountDialog()
      await openDialog()

      await choose('Hero')

      const box = q('[data-testid="add-component-detail"] > [data-testid="add-component-place"]:last-child')!
      expect(box.dataset.tone).toBe('info')
      expect(shown(box)).toBe('Adding after Rich text')
      expect(dialog()!.textContent).not.toContain('Main content')
      expect(q('[data-testid="sub-view-header"] [data-testid="field-info"]')).toBeNull()
      expect(announcer()).toBe('Hero section. Adding after Rich text.')
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test.each([
      ['before the selected component', { addAfter: false }, 'Adding before Rich text'],
      ['after the last component of a selected group', { targetIri: GROUP, addAfter: true }, 'Adding after Rich text'],
      ['before the first component of a selected group', { targetIri: GROUP, addAfter: false }, 'Adding before Image'],
    ])('names the component it goes next to: %s (#534)', async (_, event, text) => {
      await mountDialog()
      await openDialog(event)

      await choose('Hero')

      expect(shown(q('[data-testid="add-component-place"]'))).toBe(text)
      expect(announcer()).toBe(`Hero section. ${text}.`)
    })

    test.each([
      ['the selected component', { addAfter: true }, 'Adding after Rich text “Opening hours”'],
      ['the first component of a selected group, shown as its draft', { targetIri: GROUP, addAfter: false }, 'Adding before Image “Harbour at dawn”'],
    ])('quotes the text on the page of %s, on the detail screen only (#534)', async (_, event, text) => {
      const textOnPage = (html: string) => {
        const element = document.createElement('div')
        element.innerHTML = html
        document.body.append(element)
        return ref([element])
      }
      cwaState.cwa.admin.resourceStackManager.resourceStack.value[0].domElements = textOnPage('<h2>Opening hours</h2>')
      registerInstance(cwaState.cwa, '/component/images/1-draft', textOnPage('<figcaption>Harbour at dawn</figcaption>'))
      await mountDialog()
      await openDialog(event)
      expect(dialog()!.textContent).not.toMatch(/Opening hours|Harbour at dawn/)

      await choose('Hero')
      expect(shown(q('[data-testid="add-component-place"]'))).toBe(text)
      expect(announcer()).toBe(`Hero section. ${text}.`)

      q('[data-testid="sub-view-back"]')!.click()
      await flushPromises()
      expect(q('[data-testid="add-component-place"]')).toBeNull()
    })

    test.each([
      ['an empty group', { targetIri: GROUP, addAfter: true }, []],
      ['a position\'s fallback component', { targetIri: '/_/component_positions/3', addAfter: null }, ['/_/component_positions/3']],
      ['a group ending in a position with no component', { targetIri: GROUP, addAfter: true }, ['/_/component_positions/empty']],
    ])('says nothing about where it adds with no neighbour to name: %s (#534)', async (_, event, positions) => {
      cwaState.cwa.store['/_/component_positions/empty'] = { data: {} }
      cwaState.cwa.store[GROUP].data.componentPositions = positions
      await mountDialog()
      await openDialog(event)

      await choose('Hero')

      expect(q('[data-testid="add-component-place"]')).toBeNull()
      expect(announcer()).toBe('Hero section.')
    })

    test('shows the icon the list row shows beside its name, hidden from assistive technology', async () => {
      cwaState.cwa.store[GROUP].data.componentPositions = []
      await mountDialog()
      await openDialog()
      const rowIcon = qa('[role="option"]').find(option => option.dataset.value === 'HtmlContent')!.querySelector('[data-lead]')!.innerHTML

      await choose('HtmlContent')

      const lead = q('[data-testid="sub-view-header"] [data-testid="add-component-detail-lead"]')!
      expect(lead.dataset.lead).toBe('icon')
      expect(lead.innerHTML).toBe(rowIcon)
      expect(lead.querySelector('[data-icon="letter-text"]')).not.toBeNull()
      expect(lead.getAttribute('aria-hidden')).toBe('true')
    })

    test('a component with a preview image shows its icon beside the title and the image as well', async () => {
      await mountDialog()
      await openDialog()

      await choose('Hero')

      expect(q('[data-testid="add-component-image"]')!.getAttribute('src')).toBe('/hero.webp')
      const lead = q('[data-testid="sub-view-header"] [data-testid="add-component-detail-lead"]')!
      expect(lead.dataset.lead).toBe('icon')
      expect(lead.querySelector('[data-icon="panel-top"]')).not.toBeNull()
    })

    test('a component with no configured icon shows the generic icon its row shows in the header too', async () => {
      await mountDialog()
      await openDialog()

      const rowIcon = qa('[role="option"]').find(option => option.dataset.value === 'Spacer')!.querySelector('[data-lead="icon"]')!.innerHTML

      await choose('Spacer')

      expect(q('[data-testid="sub-view-header"] [data-lead="icon"]')!.innerHTML).toBe(rowIcon)
    })

    test('Enter on the highlighted row opens it', async () => {
      await mountDialog()
      await openDialog()
      await type('spa')

      await key(search(), 'ArrowDown')
      await key(search(), 'Enter')

      expect(document.getElementById(q('[data-testid="sub-view"]')!.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Spacer')
    })

    test('a chip opens it, and Back returns focus to that chip', async () => {
      await mountDialog()
      await openDialog()

      qa('[data-testid="add-component-chip"]')[1]!.click()
      await flushPromises()
      expect(document.getElementById(q('[data-testid="sub-view"]')!.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Rich text')

      q<HTMLButtonElement>('[data-testid="sub-view-back"]')!.click()
      await flushPromises()

      expect(document.activeElement).toBe(qa('[data-testid="add-component-chip"]')[1])
    })

    test('Escape goes back to the list as it was, with focus in the search, and never closes the dialog', async () => {
      await mountDialog()
      await openDialog()
      await type('spa')
      await key(search(), 'ArrowDown')
      await key(search(), 'Enter')

      await key(add(), 'Escape')

      expect(q('[data-testid="sub-view"]')).toBeNull()
      expect(search().value).toBe('spa')
      expect(document.activeElement).toBe(search())
      expect(cwaState.cwa.resourcesManager.clearAddResource).not.toHaveBeenCalled()
    })

    test('Add creates the component in the group with its default data', async () => {
      await mountDialog()
      await openDialog()
      await choose('Hero')

      add().click()

      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('Hero', '/component/heroes', true, false, { title: 'New hero' })
    })

    test('an instant add component keeps the Add now label', async () => {
      await mountDialog()
      await openDialog()
      await type('image')
      await key(search(), 'ArrowDown')
      await key(search(), 'Enter')

      expect(shown(add())).toBe('Add now')
      add().click()
      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('Image', '/component/images', false, true, {})
    })

    test('the UI and Style chosen go in the create request', async () => {
      cwaConfig.resourcesConfig = { ...resourcesConfig, HtmlContent: { ...resourcesConfig.HtmlContent, styles: { 'black-bg': { label: 'Black background', classes: 'bg-black p-2' } } } }
      cwaConfig.uiConfig = { CwaComponentHtmlContentUiAltHtmlContent: { name: 'Alternative', styles: { boxed: { label: 'Boxed', classes: 'border p-4' } } } }
      await mountDialog()
      await openDialog()
      await choose('Spacer')
      await key(add(), 'Escape')
      qa('[data-testid="add-component-chip"]')[1]!.click()
      await flushPromises()

      expect(q('[data-testid="add-component-ui"] [data-testid="select-trigger"]')!.textContent!.trim()).toBe('Default')
      await pick('add-component-style', 'Black background')
      await pick('add-component-ui', 'Alternative')
      expect(q('[data-testid="add-component-style"] [data-testid="select-trigger"]')!.textContent!.trim()).toBe('Default')
      await pick('add-component-style', 'Boxed')
      add().click()

      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('HtmlContent', '/component/html_contents', true, false, {
        uiComponent: 'CwaComponentHtmlContentUiAltHtmlContent',
        uiClassNames: ['style:boxed'],
      })
    })

    test('with the UI and Style shown but left on Default, none is sent for both', async () => {
      cwaConfig.resourcesConfig = { ...resourcesConfig, HtmlContent: { ...resourcesConfig.HtmlContent, styles: { 'black-bg': { label: 'Black background', classes: 'bg-black' } } } }
      await mountDialog()
      await openDialog()
      qa('[data-testid="add-component-chip"]')[1]!.click()
      await flushPromises()

      add().click()

      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('HtmlContent', '/component/html_contents', true, false, { uiComponent: null, uiClassNames: [] })
    })

    test('a group that allows only some UIs and styles offers only those, and adds with an allowed UI when the primary is not allowed (#488)', async () => {
      cwaConfig.resourcesConfig = { ...resourcesConfig, HtmlContent: { ...resourcesConfig.HtmlContent, styles: { 'black-bg': { label: 'Black background', classes: 'bg-black' } } } }
      cwaConfig.uiConfig = { CwaComponentHtmlContentUiAltHtmlContent: { name: 'Alternative', styles: { boxed: { label: 'Boxed', classes: 'border p-4' }, shadow: { label: 'Shadow', classes: 'shadow' } } } }
      cwaState.cwa.store[GROUP].data.allowedComponentUi = { '/component/html_contents': { ui: ['CwaComponentHtmlContentUiAltHtmlContent'], styles: ['style:shadow'] } }
      await mountDialog()
      await openDialog()
      qa('[data-testid="add-component-chip"]')[1]!.click()
      await flushPromises()

      expect(q('[data-testid="add-component-ui"] [data-testid="select-trigger"]')!.textContent!.trim()).toBe('Alternative')
      await pick('add-component-style', 'Shadow')
      add().click()

      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('HtmlContent', '/component/html_contents', true, false, {
        uiComponent: 'CwaComponentHtmlContentUiAltHtmlContent',
        uiClassNames: ['style:shadow'],
      })
    })

    describe('the configured default data', () => {
      function configureDefaults(defaultData: Record<string, unknown>) {
        cwaConfig.resourcesConfig = { ...resourcesConfig, HtmlContent: { ...resourcesConfig.HtmlContent, defaultData, styles: { 'black-bg': { label: 'Black background', classes: 'bg-black p-2' } } } }
        cwaConfig.uiConfig = { CwaComponentHtmlContentUiAltHtmlContent: { name: 'Alternative', allowMultiple: true, styles: { boxed: { label: 'Boxed', classes: 'border p-4' }, shadow: { label: 'Shadow', classes: 'shadow' } } } }
      }

      async function openHtmlContent() {
        await mountDialog()
        await openDialog()
        qa('[data-testid="add-component-chip"]')[1]!.click()
        await flushPromises()
      }

      const trigger = (testId: string) => q(`[data-testid="${testId}"] [data-testid="select-trigger"], [data-testid="${testId}"] [data-testid="multi-input"]`)!

      test('chooses the UI and the styles the default data sets, and sends them', async () => {
        configureDefaults({ title: 'Hello', uiComponent: 'CwaComponentHtmlContentUiAltHtmlContent', uiClassNames: ['style:shadow', 'style:boxed'] })
        await openHtmlContent()

        expect(trigger('add-component-ui').textContent!.trim()).toBe('Alternative')
        expect(shown(q('[data-testid="add-component-style"]'))).toContain('Boxed')
        add().click()

        expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('HtmlContent', '/component/html_contents', true, false, {
          title: 'Hello',
          uiComponent: 'CwaComponentHtmlContentUiAltHtmlContent',
          uiClassNames: ['style:boxed', 'style:shadow'],
        })
      })

      test('the styles of the default UI are chosen from the default data', async () => {
        configureDefaults({ uiClassNames: ['style:black-bg'] })
        await openHtmlContent()

        expect(trigger('add-component-ui').textContent!.trim()).toBe('Default')
        expect(trigger('add-component-style').textContent!.trim()).toBe('Black background')
        add().click()

        expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('HtmlContent', '/component/html_contents', true, false, {
          uiComponent: null,
          uiClassNames: ['style:black-bg'],
        })
      })

      test('choosing Default and no style overwrites the default data with none', async () => {
        configureDefaults({ uiComponent: 'CwaComponentHtmlContentUiAltHtmlContent', uiClassNames: ['style:shadow'] })
        await openHtmlContent()

        await pick('add-component-ui', 'Default')
        add().click()

        expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('HtmlContent', '/component/html_contents', true, false, {
          uiComponent: null,
          uiClassNames: [],
        })
      })

      test('with no UI or Style to choose, the default data is sent as configured', async () => {
        cwaConfig.resourcesConfig = { ...resourcesConfig, Hero: { ...resourcesConfig.Hero, defaultData: { title: 'New hero', uiComponent: 'CwaComponentHeroUiWide', uiClassNames: ['style:dark'] } } }
        await mountDialog()
        await openDialog()
        await choose('Hero')

        expect(q('[data-testid="add-component-ui"]')).toBeNull()
        expect(q('[data-testid="add-component-style"]')).toBeNull()
        add().click()

        expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('Hero', '/component/heroes', true, false, {
          title: 'New hero',
          uiComponent: 'CwaComponentHeroUiWide',
          uiClassNames: ['style:dark'],
        })
      })
    })

    describe('Add now while it adds', () => {
      function addingInstantly() {
        let finish!: (resource?: Record<string, unknown>) => void
        cwaState.cwa.resourcesManager.setAddResourceEventResource.mockImplementation(() => {
          cwaState.cwa.resources.newResource.value = { data: { _metadata: { adding: { instantAdd: true } } } }
        })
        cwaState.cwa.resourcesManager.addResourceAction.mockImplementation(() => new Promise((resolve) => {
          finish = resolve
        }))
        cwaState.cwa.resourcesManager.clearAddResourceEventResource.mockImplementation(() => {
          cwaState.cwa.resources.newResource.value = undefined
        })
        return { finish: (resource?: Record<string, unknown>) => finish(resource) }
      }

      async function openImage() {
        await mountDialog()
        await openDialog()
        await type('image')
        await key(search(), 'ArrowDown')
        await key(search(), 'Enter')
      }

      test('a double click adds once, and Add says it is busy', async () => {
        addingInstantly()
        await openImage()

        add().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
        await flushPromises()
        add().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
        await flushPromises()

        expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledTimes(1)
        expect(cwaState.cwa.resourcesManager.addResourceAction).toHaveBeenCalledTimes(1)
        expect(add().getAttribute('aria-disabled')).toBe('true')
        expect(add().getAttribute('aria-busy')).toBe('true')
      })

      test('a second click before the add starts adds nothing more', async () => {
        addingInstantly()
        await openImage()

        add().click()
        add().click()
        await flushPromises()

        expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledTimes(1)
      })

      test('focus that was in the detail goes to Add when the spinner replaces it, and stays there when the add fails', async () => {
        const { finish } = addingInstantly()
        await openImage()
        const back = q('[data-testid="sub-view-back"]')!
        back.focus()

        add().click()
        await flushPromises()
        expect(q('[data-testid="add-component-detail"]')).toBeNull()
        expect(document.activeElement).toBe(add())

        finish(undefined)
        await flushPromises()

        expect(q('[data-testid="add-component-detail"]')).not.toBeNull()
        expect(document.activeElement).toBe(add())
        expect(add().hasAttribute('aria-disabled')).toBe(false)
      })
    })
  })

  describe('Add before a component is chosen', () => {
    test('is not in the footer on the list, shows on the detail and goes again after Back', async () => {
      await mountDialog()
      await openDialog()

      expect(q('[data-testid="add-component-add"]')).toBeNull()
      expect(qa('footer button').map(shown)).toEqual(['Cancel'])

      await choose('Spacer')

      expect(qa('footer button').map(shown)).toEqual(['Cancel', 'Add'])
      expect(document.activeElement).toBe(add())

      await key(add(), 'Escape')

      expect(q('[data-testid="sub-view"]')).toBeNull()
      expect(q('[data-testid="add-component-add"]')).toBeNull()
      expect(dialog()).not.toBeNull()
      expect(document.activeElement).toBe(search())

      await choose('Spacer')
      q<HTMLButtonElement>('[data-testid="sub-view-back"]')!.click()
      await flushPromises()

      expect(q('[data-testid="add-component-add"]')).toBeNull()
      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).not.toHaveBeenCalled()
    })

    test('Cancel closes the dialog', async () => {
      await mountDialog()
      await openDialog()

      q<HTMLButtonElement>('[data-testid="add-component-cancel"]')!.click()
      await flushPromises()

      expect(cwaState.cwa.resourcesManager.clearAddResource).toHaveBeenCalled()
      expect(dialog()).toBeNull()
    })
  })

  describe('Dynamic', () => {
    async function openDynamic() {
      cwaState.cwa.resources.isDynamicPage.value = true
      await mountDialog()
      await openDialog()
      await choose('ComponentPosition')
    }

    test('a page data type the app does not name is described by words from its class', async () => {
      cwaState.cwa.resources.pageData.value = { data: { '@type': 'ProductPageData' } }
      await openDynamic()

      expect(shown(q('[data-testid="add-component-description"]')!)).toBe('Changes per product page data: each product page data picks what shows here')
    })

    test('on a template page with no page data loaded, it is described per page', async () => {
      cwaState.cwa.resources.pageData.value = undefined as never
      await openDynamic()

      expect(shown(q('[data-testid="add-component-description"]')!)).toBe('Changes per page: each page picks what shows here')
    })

    test('its detail describes it as plain text', async () => {
      await openDynamic()

      const description = q('[data-testid="add-component-description"]')!
      expect(shown(description)).toBe('Changes per blog article: each blog article picks what shows here')
      expect(description.children).toHaveLength(0)
    })

    test('Field is visibly disabled until a data type is chosen, with its reason behind its ⓘ and read with the field, and Data type has focus', async () => {
      await openDynamic()

      const field = q('[data-testid="add-component-field"] [data-testid="select-trigger"]')!
      expect(field.getAttribute('aria-disabled')).toBe('true')
      expect(field.hasAttribute('disabled')).toBe(false)
      expect(field.className).toContain('cwa:text-fg-disabled')
      expect(q('[data-testid="add-component-field"] [data-testid="field-info"]')).not.toBeNull()
      expect(field.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)?.textContent).join(' ')).toContain('Choose a data type first.')
      expect(document.activeElement).toBe(q('[data-testid="add-component-data-type"] [data-testid="select-trigger"]'))
      expect(add().getAttribute('aria-disabled')).toBe('true')
      expect(document.getElementById(add().getAttribute('aria-describedby')!)!.textContent).toBe('Choose a data type and a field first.')
    })

    test('while a data type\'s fields load, Field says Loading… and stays disabled, as the old dialog did', async () => {
      let resolveFields: (options: { label: string, value: string }[]) => void = () => undefined
      dynamicOptions.getPropertyOptions.mockReturnValueOnce(new Promise((resolve) => {
        resolveFields = resolve
      }))
      await openDynamic()

      await pick('add-component-data-type', 'Blog articles')
      const field = () => q('[data-testid="add-component-field"] [data-testid="select-trigger"]')!
      expect(shown(field())).toContain('Loading…')
      expect(field().getAttribute('aria-disabled')).toBe('true')

      resolveFields([{ label: 'Hero image', value: 'heroImage' }])
      await flushPromises()
      expect(shown(field())).toContain('Choose a field')
      expect(field().getAttribute('aria-disabled')).toBeNull()
    })

    test('choosing a data type enables Field with its options, and Add sends the position with both', async () => {
      await openDynamic()

      await pick('add-component-data-type', 'Blog articles')
      const field = q('[data-testid="add-component-field"] [data-testid="select-trigger"]')!
      expect(field.getAttribute('aria-disabled')).toBeNull()
      expect(fieldExplanation(q('[data-testid="add-component-field"]')!, 'The page data property that holds the component.')).toEqual({ info: true, line: false })
      expect(dynamicOptions.getPropertyOptions).toHaveBeenCalledWith('App\\Entity\\BlogArticleData', null)
      await pick('add-component-field', 'Hero image')

      expect(shown(add())).toBe('Add now')
      add().click()
      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('ComponentPosition', '/_/component_positions', false, true, {
        pageDataClass: 'App\\Entity\\BlogArticleData',
        pageDataProperty: 'heroImage',
      })
    })
  })

  describe('keyboard between the chips and the list', () => {
    test('arrows move along the chips, and Down goes to the list with the first option highlighted', async () => {
      await mountDialog()
      await openDialog()
      const chips = qa('[data-testid="add-component-chip"]')
      expect(chips.map(chip => chip.tabIndex)).toEqual([0, -1])

      chips[0]!.focus()
      await key(chips[0]!, 'ArrowRight')
      expect(document.activeElement).toBe(chips[1])
      expect(chips.map(chip => chip.tabIndex)).toEqual([-1, 0])
      await key(chips[1]!, 'Home')
      expect(document.activeElement).toBe(chips[0])

      await key(chips[0]!, 'ArrowDown')
      expect(document.activeElement).toBe(search())
      expect(search().getAttribute('aria-activedescendant')).toBe(qa('[role="option"]')[0]!.id)

      await key(search(), 'ArrowUp')
      expect(document.activeElement).toBe(chips[0])
    })
  })

  describe('a group that hides the search (#535)', () => {
    const listbox = () => q('[role="listbox"]')!

    beforeEach(() => {
      cwaState.cwa.admin.resourceStackManager.resourceStack.value[2].resourceOps = { hideComponentSearch: true }
    })

    test('has no search, and its list is named Components and takes the opening focus with nothing highlighted', async () => {
      await mountDialog()
      await openDialog()

      expect(search()).toBeNull()
      expect(listbox().getAttribute('aria-label')).toBe('Components')
      expect(document.activeElement).toBe(listbox())
      expect(qa('[role="option"][data-highlighted]')).toHaveLength(0)
      expect(await axe(document.body)).toHaveNoViolations()
    })

    test('arrows and Enter choose a component, Back returns focus to its row, and Enter there opens it again', async () => {
      await mountDialog()
      await openDialog()

      await key(listbox(), 'ArrowDown')
      await key(document.activeElement as HTMLElement, 'ArrowDown')
      expect((document.activeElement as HTMLElement).dataset.value).toBe('Image')
      await key(document.activeElement as HTMLElement, 'Enter')
      expect(q('[data-testid="sub-view-title"]')!.textContent!.trim()).toBe('Image')
      expect(document.activeElement).toBe(add())

      await key(add(), 'Escape')
      expect((document.activeElement as HTMLElement).dataset.value).toBe('Image')
      await key(document.activeElement as HTMLElement, 'Enter')
      expect(q('[data-testid="sub-view-title"]')!.textContent!.trim()).toBe('Image')
    })

    test('Up from the list reaches the chips, and Down from them the first row', async () => {
      await mountDialog()
      await openDialog()

      await key(listbox(), 'ArrowUp')
      const chip = qa('[data-testid="add-component-chip"]')[0]!
      expect(document.activeElement).toBe(chip)
      await key(chip, 'ArrowDown')
      expect(document.activeElement).toBe(qa('[role="option"]')[0])
    })

    test('with nothing to add it says so and offers no search to clear', async () => {
      cwaState.cwa.store[GROUP].data.allowedComponents = ['/component/no_front_ends']
      await mountDialog()
      await openDialog()

      expect(shown(q('[data-testid="add-component-none"]'))).toBe('No components can be added here')
    })
  })

  describe('a group with one component to add (#536)', () => {
    test('opens on its detail with no Back, focus on Add and nothing added until Add is clicked', async () => {
      cwaState.cwa.store[GROUP].data.allowedComponents = ['/component/maps', '/component/no_front_ends']
      await mountDialog()
      await openDialog()

      expect(q('[data-testid="sub-view-title"]')!.textContent!.trim()).toBe('Map location')
      expect(q('[data-testid="sub-view-back"]')).toBeNull()
      expect(document.activeElement).toBe(add())
      expect(announcer()).toBe('Map location. Adding after Rich text.')
      expect(await axe(document.body)).toHaveNoViolations()
      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).not.toHaveBeenCalled()

      add().click()
      expect(cwaState.cwa.resourcesManager.setAddResourceEventResource).toHaveBeenCalledWith('Map', '/component/maps', false, false, {})
    })

    test('Escape closes the dialog', async () => {
      cwaState.cwa.store[GROUP].data.allowedComponents = ['/component/heroes']
      await mountDialog()
      await openDialog()

      await key(add(), 'Escape')

      expect(cwaState.cwa.resourcesManager.clearAddResource).toHaveBeenCalled()
      expect(dialog()).toBeNull()
    })

    test('lists them when Dynamic is offered beside the one component', async () => {
      cwaState.cwa.resources.isDynamicPage.value = true
      cwaState.cwa.store[GROUP].data.allowedComponents = ['/component/heroes', '/_/component_positions']
      await mountDialog()
      await openDialog()

      expect(q('[data-testid="sub-view"]')).toBeNull()
      expect(optionValues()).toEqual(['Hero', 'ComponentPosition'])
    })

    test('opens on Dynamic, with focus on Data type, when that is all there is', async () => {
      cwaState.cwa.resources.isDynamicPage.value = true
      cwaState.cwa.store[GROUP].data.allowedComponents = ['/_/component_positions']
      await mountDialog()
      await openDialog()

      expect(q('[data-testid="sub-view-title"]')!.textContent!.trim()).toBe('Dynamic')
      expect(document.activeElement).toBe(q('[data-testid="add-component-data-type"] [data-testid="select-trigger"]'))
    })

    test('a search that leaves one match still lists it', async () => {
      await mountDialog()
      await openDialog()
      await type('spacer')

      expect(optionValues()).toEqual(['Spacer'])
      expect(q('[data-testid="sub-view"]')).toBeNull()
    })
  })

  test('an instant add, once saved, is added and selected, as before', async () => {
    await mountDialog()
    await openDialog()

    cwaState.cwa.resources.newResource.value = { data: { _metadata: { adding: { instantAdd: true } } } }
    await flushPromises()

    expect(cwaState.cwa.resourcesManager.addResourceAction).toHaveBeenCalled()
    expect(cwaState.cwa.admin.selectResource).toHaveBeenCalledWith('/component/images/new')
    expect(cwaState.cwa.resourcesManager.clearAddResourceEventResource).toHaveBeenCalled()
  })

  describe('after Add, focus goes to the new component and its name is said (#656)', () => {
    const added: Element[] = []

    afterEach(() => {
      added.splice(0).forEach(element => element.remove())
    })

    function componentOnPage(iri: string) {
      const element = document.createElement('div')
      element.setAttribute('tabindex', '0')
      document.body.append(element)
      added.push(element)
      registerInstance(cwaState.cwa, iri, ref([element]))
      return element
    }

    test('Add puts focus on the component it put in the page, once the dialog has gone, and says it was added', async () => {
      cwaState.cwa.resourcesManager.setAddResourceEventResource.mockImplementation(() => {
        cwaState.cwa.resources.newResource.value = { data: { _metadata: { adding: { instantAdd: false } } } }
      })
      await mountDialog()
      await openDialog()
      await choose('Hero')
      add().focus()

      add().click()
      await flushPromises()
      expect(dialog()).toBeNull()
      const component = componentOnPage(NEW_RESOURCE_IRI)

      await vi.waitFor(() => expect(document.activeElement).toBe(component))
      expect(cwaState.announce).toHaveBeenCalledWith('Hero section added')
    })

    test('focus left in the bar that opened the dialog still moves to the added component', async () => {
      cwaState.cwa.resourcesManager.setAddResourceEventResource.mockImplementation(() => {
        cwaState.cwa.resources.newResource.value = { data: { _metadata: { adding: { instantAdd: false } } } }
      })
      const bar = document.createElement('div')
      bar.setAttribute('data-testid', 'manager-bar')
      const more = document.createElement('button')
      bar.append(more)
      document.body.append(bar)
      added.push(bar)
      await mountDialog()
      await openDialog()
      await choose('Hero')

      add().click()
      await flushPromises()
      more.focus()
      const component = componentOnPage(NEW_RESOURCE_IRI)

      await vi.waitFor(() => expect(document.activeElement).toBe(component))
    })

    test('an instant add puts focus on the created component once it is on screen and says it was added', async () => {
      await mountDialog()
      await openDialog()
      await type('image')
      await key(search(), 'ArrowDown')
      await key(search(), 'Enter')
      cwaState.cwa.resourcesManager.setAddResourceEventResource.mockImplementation(() => {
        cwaState.cwa.resources.newResource.value = { data: { _metadata: { adding: { instantAdd: true } } } }
      })
      cwaState.cwa.resourcesManager.addResourceAction.mockImplementationOnce(async () => {
        cwaState.cwa.resourcesManager.clearAddResource()
        return { '@id': '/component/images/new' }
      })
      add().click()
      await flushPromises()
      const component = componentOnPage('/component/images/new')

      await vi.waitFor(() => expect(document.activeElement).toBe(component))
      expect(cwaState.announce).toHaveBeenCalledWith('Image added')
    })

    test('a refused instant add says nothing and moves no focus', async () => {
      cwaState.cwa.resourcesManager.addResourceAction.mockResolvedValueOnce(undefined)
      await mountDialog()
      await openDialog()
      componentOnPage('/component/images/new')

      cwaState.cwa.resources.newResource.value = { data: { _metadata: { adding: { instantAdd: true } } } }
      await flushPromises()

      expect(cwaState.announce).not.toHaveBeenCalled()
    })
  })

  test.each(['list', 'search', 'no match', 'not allowed', 'detail', 'detail without image', 'dynamic', 'dynamic typed'])('has no axe violations: %s', async (state) => {
    cwaState.cwa.resources.isDynamicPage.value = true
    await mountDialog()
    await openDialog()
    if (state === 'search') {
      await type('i')
    }
    if (state === 'no match') {
      await type('zzz')
    }
    if (state === 'not allowed') {
      await type('map')
    }
    if (state === 'detail') {
      await choose('Hero')
    }
    if (state === 'detail without image') {
      await choose('Spacer')
    }
    if (state.startsWith('dynamic')) {
      await choose('ComponentPosition')
    }
    if (state === 'dynamic typed') {
      await pick('add-component-data-type', 'Blog articles')
    }

    expect(await axe(document.body)).toHaveNoViolations()
  })
})
