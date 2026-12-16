// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import OrphanedPage from './orphaned.vue'
import CopyableText from '#cwa/templates/components/core/admin/CopyableText.vue'
import * as cwaComposable from '#cwa/composables/cwa'
import { useRouter } from '#app/composables/router'
import cwaAdmin from '#cwa-layer/middleware/cwa-admin'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'

const { mockReveal } = vi.hoisted(() => ({ mockReveal: vi.fn() }))

vi.mock('vuejs-confirm-dialog', () => ({
  install: vi.fn(),
  createConfirmDialog: vi.fn(() => ({ reveal: mockReveal })),
}))

const COMPONENT = '/component/html_contents/c1'
const POSITION = '/_/component_positions/p1'
const GROUP = '/_/component_groups/g1'

function report(overrides: Record<string, any> = {}) {
  return {
    generatedAt: '2026-09-25T10:00:00+00:00',
    components: [COMPONENT],
    componentPositions: [POSITION],
    componentGroups: [GROUP],
    ...overrides,
  }
}

function deletion(deleted: Record<string, string[]> = {}, rejected: { iri: string, reason: string }[] = []) {
  return {
    deleted: { componentGroups: [], componentPositions: [], components: [], ...deleted },
    rejected,
  }
}

function statusError(statusCode?: number) {
  return Object.assign(new Error('failed'), { statusCode })
}

const mockFetchReport = vi.fn()
const mockRequestScan = vi.fn()
const mockDeleteOrphans = vi.fn()
const mockFetch = vi.fn()
const mockFetchFileReport = vi.fn()
const mockRequestFileScan = vi.fn()
const mockDeleteOrphanedFiles = vi.fn()

const ORPHAN_FILE = { adapter: 'local', path: 'files/a.png' }
const ORPHAN_FILE_S3 = { adapter: 's3', path: 'files/b.pdf' }
const MISSING = { resource: '/component/images/i1', adapter: 'local', path: 'files/gone.png' }
const INVALID = { resource: '/component/images/i2', field: 'imageFile', adapter: 's3', path: 'files/huge.png', violations: ['The image is too large.', 'The mime type is invalid.'] }

function fileReport(overrides: Record<string, any> = {}) {
  return {
    generatedAt: '2026-09-24T09:00:00.123456+00:00',
    orphanedFiles: [ORPHAN_FILE, ORPHAN_FILE_S3],
    unknownFiles: [{ adapter: 'local', path: 'files/logo.png' }],
    missingFiles: [MISSING],
    invalidFiles: [INVALID],
    ...overrides,
  }
}

async function setup(attach = false) {
  // @ts-expect-error partial mock
  vi.spyOn(cwaComposable, 'useCwa').mockImplementation(() => ({
    fetch: mockFetch,
    orphanedResources: {
      fetchReport: mockFetchReport,
      requestScan: mockRequestScan,
      deleteOrphans: mockDeleteOrphans,
      fetchFileReport: mockFetchFileReport,
      requestFileScan: mockRequestFileScan,
      deleteOrphanedFiles: mockDeleteOrphanedFiles,
    },
  }))
  const wrapper = mount(OrphanedPage, {
    attachTo: attach ? document.body : undefined,
    global: {
      stubs: {
        ListHeading: true,
        Spinner: true,
      },
    },
  })
  await flushPromises()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof setup>>

function button(wrapper: Wrapper, text: string, within?: string) {
  const root = within ? wrapper.find(`[data-testid="${within}"]`) : wrapper
  return root.findAll('button').find(b => b.findAll('span').some(span => span.text() === text && !span.classes('cwa:sr-only')))
}

async function click(wrapper: Wrapper, text: string, within?: string) {
  await button(wrapper, text, within)!.trigger('click')
  await flushPromises()
}

function rowIris(wrapper: Wrapper, section: string) {
  return wrapper.find(`[data-testid="orphaned-section-${section}"]`).findAll('[data-testid="orphaned-row-iri"]').map(el => el.text())
}

describe('Orphaned resources page', () => {
  beforeAll(async () => {
    await import('#cwa/admin/confirm-dialog')
    await import('#cwa/templates/components/core/ui/Confirm.vue')
  })

  beforeEach(() => {
    mockFetchReport.mockReset().mockResolvedValue(report())
    mockRequestScan.mockReset().mockResolvedValue(undefined)
    mockDeleteOrphans.mockReset().mockResolvedValue(deletion())
    mockFetch.mockReset()
    mockFetchFileReport.mockReset().mockResolvedValue(fileReport())
    mockRequestFileScan.mockReset().mockResolvedValue(undefined)
    mockDeleteOrphanedFiles.mockReset().mockResolvedValue({ deleted: [], rejected: [] })
    mockReveal.mockReset().mockResolvedValue({ isCanceled: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  describe('accessibility', () => {
    async function expectNoViolations() {
      expect(await axe(document.body)).toHaveNoViolations()
    }

    test('before any scan has no axe violations', async () => {
      mockFetchReport.mockRejectedValue(statusError(404))
      mockFetchFileReport.mockRejectedValue(statusError(404))
      await setup(true)
      expect(document.querySelector('[data-testid="orphaned-no-scan"]')).not.toBeNull()
      await expectNoViolations()
    })

    test('while loading has no axe violations and is busy', async () => {
      mockFetchReport.mockReturnValue(new Promise(() => {}))
      mockFetchFileReport.mockReturnValue(new Promise(() => {}))
      await setup(true)
      expect(document.querySelector('[data-testid="orphaned-resources"]')!.getAttribute('aria-busy')).toBe('true')
      expect(document.querySelector('[data-testid="orphaned-files"]')!.getAttribute('aria-busy')).toBe('true')
      await expectNoViolations()
    })

    test('a full report has no axe violations', async () => {
      await setup(true)
      await expectNoViolations()
    })

    test('empty sections have no axe violations', async () => {
      mockFetchReport.mockResolvedValue(report({ components: [], componentPositions: [], componentGroups: [] }))
      mockFetchFileReport.mockResolvedValue(fileReport({ orphanedFiles: [], unknownFiles: [], missingFiles: [], invalidFiles: [] }))
      await setup(true)
      await expectNoViolations()
    })

    test('errors have no axe violations', async () => {
      mockFetchReport.mockRejectedValue(statusError(500))
      mockFetchFileReport.mockRejectedValue(statusError(500))
      await setup(true)
      expect(document.querySelector('[data-testid="orphaned-error"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="orphaned-files-error"]')).not.toBeNull()
      await expectNoViolations()
    })

    test('a scan still pending has no axe violations', async () => {
      vi.useFakeTimers()
      const wrapper = await setup(true)
      await button(wrapper, 'Scan again')!.trigger('click')
      await vi.advanceTimersByTimeAsync(60_000)
      await flushPromises()
      expect(document.querySelector('[data-testid="orphaned-pending"]')).not.toBeNull()
      vi.useRealTimers()
      await expectNoViolations()
    })

    test('an open row view has no axe violations, and its data is a focusable region with a focus ring', async () => {
      mockFetch.mockReturnValue({ response: Promise.resolve({ _data: { '@id': GROUP, 'reference': 'orphan-group' } }) })
      const wrapper = await setup(true)
      await click(wrapper, 'View', 'orphaned-section-componentGroups')
      const data = wrapper.find('[data-testid="orphaned-row-data"]')
      expect(data.attributes('tabindex')).toBe('0')
      expect(data.attributes('aria-label')).toBe(`Data of ${GROUP}`)
      expect(drawsFocusRing(data.classes())).toBe(true)
      await expectNoViolations()
    })

    test('a delete outcome with rejections has no axe violations', async () => {
      const wrapper = await setup(true)
      mockDeleteOrphans.mockResolvedValue(deletion({ components: [COMPONENT] }, [{ iri: GROUP, reason: 'not_found' }]))
      mockDeleteOrphanedFiles.mockResolvedValue({ deleted: [ORPHAN_FILE], rejected: [] })
      await click(wrapper, 'Delete everything')
      await click(wrapper, 'Delete everything', 'orphaned-files')
      expect(wrapper.find('[data-testid="orphaned-delete-outcome"]').attributes('data-tone')).toBe('warning')
      expect(wrapper.find('[data-testid="orphaned-files-delete-outcome"]').attributes('data-tone')).toBe('success')
      await expectNoViolations()
    })

    test('the link to an invalid file\'s resource draws a focus ring', async () => {
      const wrapper = await setup()
      const link = wrapper.find('[data-testid="orphaned-files-section-invalid"]').findComponent({ name: 'NuxtLink' })
      expect(drawsFocusRing(link.classes())).toBe(true)
    })

    test('every row button names the row it acts on', async () => {
      const wrapper = await setup()
      const names = wrapper.find('[data-testid="orphaned-section-componentGroups"]').findAll('li button').map(b => b.attributes('aria-label'))
      expect(names).toEqual([`Copy ID ${GROUP}`, `View ${GROUP}`, `Delete ${GROUP}`])
      const fileNames = wrapper.find('[data-testid="orphaned-files-section-orphaned"]').findAll('li button').map(b => b.attributes('aria-label'))
      expect(fileNames).toEqual(['Copy path files/a.png', 'Delete files/a.png (local)', 'Copy path files/b.pdf', 'Delete files/b.pdf (s3)'])
    })

    test('a failure is announced once through the page\'s polite region', async () => {
      const wrapper = await setup()
      mockRequestScan.mockRejectedValue(statusError(403))
      await click(wrapper, 'Scan again')
      await vi.waitFor(() => expect(wrapper.find('[data-testid="orphaned-announcer"]').text()).toBe('The scan could not be requested (403). Please try again.'))
      expect(wrapper.find('[data-testid="orphaned-announcer"]').attributes('aria-live')).toBe('polite')
    })
  })

  describe('copying IDs and paths (#461)', () => {
    function copies(wrapper: Wrapper, within: string) {
      return wrapper.find(`[data-testid="${within}"]`).findAllComponents(CopyableText).map(copy => [copy.props('text'), copy.props('kind') ?? 'id'])
    }

    test('every resource row offers Copy ID for exactly the IRI it shows', async () => {
      const wrapper = await setup()
      expect(copies(wrapper, 'orphaned-section-components')).toEqual([[COMPONENT, 'id']])
      expect(copies(wrapper, 'orphaned-section-componentPositions')).toEqual([[POSITION, 'id']])
      expect(copies(wrapper, 'orphaned-section-componentGroups')).toEqual([[GROUP, 'id']])
      expect(wrapper.find('[data-testid="orphaned-section-components"]').findComponent(CopyableText).text()).toBe(COMPONENT)
    })

    test('copying a row copies its IRI and the page announces it', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
      const wrapper = await setup()
      await wrapper.find('[data-testid="orphaned-section-componentGroups"]').get(`button[aria-label="Copy ID ${GROUP}"]`).trigger('click')
      await flushPromises()
      expect(writeText).toHaveBeenCalledWith(GROUP)
      await vi.waitFor(() => expect(wrapper.find('[data-testid="orphaned-announcer"]').text()).toBe('ID copied'))
      vi.unstubAllGlobals()
    })

    test('a file row offers Copy path for its path, and a row naming a resource Copy ID for its IRI', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
      const wrapper = await setup()
      expect(copies(wrapper, 'orphaned-files-section-orphaned')).toEqual([['files/a.png', 'path'], ['files/b.pdf', 'path']])
      expect(copies(wrapper, 'orphaned-files-section-unknown')).toEqual([['files/logo.png', 'path']])
      expect(copies(wrapper, 'orphaned-files-section-missing')).toEqual([['/component/images/i1', 'id'], ['files/gone.png', 'path']])
      expect(copies(wrapper, 'orphaned-files-section-invalid')).toEqual([['/component/images/i2', 'id'], ['files/huge.png', 'path']])
      expect(wrapper.find('[data-testid="orphaned-files-section-invalid"]').findComponent(CopyableText).findComponent({ name: 'NuxtLink' }).text()).toBe('/component/images/i2')
      await wrapper.find('[data-testid="orphaned-files-section-orphaned"]').get('button[aria-label="Copy path files/a.png"]').trigger('click')
      await flushPromises()
      expect(writeText).toHaveBeenCalledWith('files/a.png')
      await vi.waitFor(() => expect(wrapper.find('[data-testid="orphaned-announcer"]').text()).toBe('Path copied'))
      vi.unstubAllGlobals()
    })

    test('what a delete kept is listed with Copy ID or Copy path', async () => {
      const wrapper = await setup()
      mockDeleteOrphans.mockResolvedValue(deletion({}, [{ iri: COMPONENT, reason: 'not_orphaned' }]))
      await click(wrapper, 'Delete everything')
      expect(copies(wrapper, 'orphaned-delete-outcome')).toEqual([[COMPONENT, 'id']])
      mockDeleteOrphanedFiles.mockResolvedValue({ deleted: [], rejected: [{ path: 'files/x.png', reason: 'not_orphaned' }] })
      await click(wrapper, 'Delete everything', 'orphaned-files')
      expect(copies(wrapper, 'orphaned-files-delete-outcome')).toEqual([['files/x.png', 'path']])
    })
  })

  test('deletes are danger buttons and scans and views are plain ones', async () => {
    const wrapper = await setup()
    const looks = (text: string, within?: string) => button(wrapper, text, within)!.classes()
    for (const [text, within] of [['Delete everything'], ['Delete all', 'orphaned-section-components'], ['Delete', 'orphaned-section-components'], ['Delete', 'orphaned-files-section-orphaned']]) {
      expect(looks(text!, within)).toContain('cwa:text-danger-fg')
    }
    for (const [text, within] of [['Scan again'], ['View', 'orphaned-section-components'], ['Scan files', 'orphaned-files']]) {
      expect(looks(text!, within)).not.toContain('cwa:text-danger-fg')
      expect(looks(text!, within)).toContain('cwa:bg-button')
    }
  })

  test('delete all and delete everything ask for the count to be typed; one row asks simply', async () => {
    const wrapper = await setup()
    await click(wrapper, 'Delete all', 'orphaned-section-components')
    await click(wrapper, 'Delete everything')
    await click(wrapper, 'Delete', 'orphaned-section-componentGroups')
    expect(mockReveal.mock.calls.map(call => call[0].typed)).toEqual([
      { noun: 'number of components', value: '1' },
      { noun: 'number of resources', value: '3' },
      undefined,
    ])
    expect(mockReveal.mock.calls.map(call => call[0].keep)).toEqual(['Don\'t delete', 'Don\'t delete', 'Don\'t delete'])
  })

  test('is the _cwa-orphaned admin route the settings page links to', () => {
    expect(useRouter().resolve({ name: '_cwa-orphaned' }).path).toBe('/_cwa/orphaned')
  })

  test('is guarded by the cwa-admin middleware, which runs on the server as well as the client', () => {
    const matched = useRouter().resolve({ name: '_cwa-orphaned' }).matched
    expect(matched.some(record => ([] as unknown[]).concat(record.meta.middleware ?? []).includes(cwaAdmin))).toBe(true)
  })

  test('before any scan it says so plainly and offers a scan', async () => {
    mockFetchReport.mockRejectedValue(statusError(404))
    const wrapper = await setup()
    expect(wrapper.find('[data-testid="orphaned-no-scan"]').text()).toContain('No scan has been run yet.')
    expect(button(wrapper, 'Scan')).toBeDefined()
    expect(wrapper.find('[data-testid="orphaned-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="orphaned-section-components"]').exists()).toBe(false)
  })

  test('a report shows when it was generated, that it reflects that scan, and a scan again button', async () => {
    const wrapper = await setup()
    const summary = wrapper.find('[data-testid="orphaned-summary"]').text()
    expect(summary).toContain('Last scanned 25 Sep 2026')
    expect(summary).toContain('This report reflects that scan.')
    expect(button(wrapper, 'Scan again')).toBeDefined()
    expect(wrapper.find('[data-testid="orphaned-no-scan"]').exists()).toBe(false)
  })

  test('lists each section in order, components first, with the component collection', async () => {
    const wrapper = await setup()
    const sections = wrapper.findAll('[data-testid^="orphaned-section-"]').map(el => el.find('h3').text())
    expect(sections).toEqual(['Components (1)', 'Component positions (1)', 'Component groups (1)'])
    expect(rowIris(wrapper, 'components')).toEqual([COMPONENT])
    expect(rowIris(wrapper, 'componentPositions')).toEqual([POSITION])
    expect(rowIris(wrapper, 'componentGroups')).toEqual([GROUP])
    expect(wrapper.find('[data-testid="orphaned-section-components"]').text()).toContain('html_contents')
  })

  test('an empty section says there is nothing orphaned of that kind and offers no delete', async () => {
    mockFetchReport.mockResolvedValue(report({ componentPositions: [] }))
    const wrapper = await setup()
    const section = wrapper.find('[data-testid="orphaned-section-componentPositions"]')
    expect(section.text()).toContain('No orphaned component positions.')
    expect(button(wrapper, 'Delete all', 'orphaned-section-componentPositions')).toBeUndefined()
  })

  test('a report failure keeps the page and shows its status', async () => {
    mockFetchReport.mockRejectedValue(statusError(500))
    const wrapper = await setup()
    expect(wrapper.find('[data-testid="orphaned-error"]').text()).toContain('The report could not be loaded (500). Please try again.')
    expect(wrapper.find('[data-testid="orphaned-no-scan"]').exists()).toBe(false)
  })

  test('scanning requests a scan and shows the new report', async () => {
    const wrapper = await setup()
    mockFetchReport.mockResolvedValue(report({ generatedAt: '2026-09-26T10:00:00+00:00', components: [] }))
    await click(wrapper, 'Scan again')
    expect(mockRequestScan).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="orphaned-summary"]').text()).toContain('26 Sep 2026')
    expect(rowIris(wrapper, 'components')).toEqual([])
  })

  test('a scan that has not finished within the polling bound says it was requested', async () => {
    vi.useFakeTimers()
    const wrapper = await setup()
    await button(wrapper, 'Scan again')!.trigger('click')
    await vi.advanceTimersByTimeAsync(60_000)
    await flushPromises()
    expect(wrapper.text()).toContain('The scan has been requested but has not finished yet. Reload this page in a moment to see the new report.')
  })

  test('a failed scan request shows its status', async () => {
    mockRequestScan.mockRejectedValue(statusError(403))
    const wrapper = await setup()
    await click(wrapper, 'Scan again')
    expect(wrapper.find('[data-testid="orphaned-error"]').text()).toContain('The scan could not be requested (403). Please try again.')
  })

  test('view shows the resource data and hide removes it', async () => {
    mockFetch.mockReturnValue({ response: Promise.resolve({ _data: { '@id': GROUP, 'reference': 'orphan-group' } }) })
    const wrapper = await setup()
    await click(wrapper, 'View', 'orphaned-section-componentGroups')
    const pre = wrapper.find('[data-testid="orphaned-section-componentGroups"] pre')
    expect(pre.text()).toContain('"reference": "orphan-group"')
    await click(wrapper, 'Hide', 'orphaned-section-componentGroups')
    expect(wrapper.find('[data-testid="orphaned-section-componentGroups"] pre').exists()).toBe(false)
  })

  test('deleting a row asks first, and a cancel sends nothing', async () => {
    mockReveal.mockResolvedValue({ isCanceled: true })
    const wrapper = await setup()
    await click(wrapper, 'Delete', 'orphaned-section-componentGroups')
    expect(mockReveal).toHaveBeenCalledTimes(1)
    expect(mockDeleteOrphans).not.toHaveBeenCalled()
    expect(rowIris(wrapper, 'componentGroups')).toEqual([GROUP])
  })

  test('a confirmed delete sends that IRI, shows the re-read report and what was deleted, without rescanning', async () => {
    const wrapper = await setup()
    mockDeleteOrphans.mockResolvedValue(deletion({ componentGroups: [GROUP], componentPositions: [POSITION] }))
    mockFetchReport.mockResolvedValue(report({ componentPositions: [], componentGroups: [] }))
    await click(wrapper, 'Delete', 'orphaned-section-componentGroups')
    expect(mockDeleteOrphans).toHaveBeenCalledWith({ iris: [GROUP] })
    expect(rowIris(wrapper, 'componentGroups')).toEqual([])
    expect(rowIris(wrapper, 'componentPositions')).toEqual([])
    expect(wrapper.find('[data-testid="orphaned-delete-outcome"]').text()).toContain('Deleted 1 component position and 1 component group, including anything they contained.')
    expect(mockRequestScan).not.toHaveBeenCalled()
  })

  test('resources the API kept or found already gone are listed with the reason', async () => {
    const wrapper = await setup()
    mockDeleteOrphans.mockResolvedValue(deletion({}, [
      { iri: COMPONENT, reason: 'not_orphaned' },
      { iri: GROUP, reason: 'not_found' },
    ]))
    mockFetchReport.mockResolvedValue(report({ componentGroups: [] }))
    await click(wrapper, 'Delete everything')
    const items = wrapper.find('[data-testid="orphaned-delete-outcome"]').findAll('li').map(li => [li.findComponent(CopyableText).text(), li.findAll('span').at(-1)!.text()])
    expect(items).toEqual([
      [COMPONENT, 'Kept: it is in use again, or it is a draft.'],
      [GROUP, 'Already gone.'],
    ])
    expect(wrapper.find('[data-testid="orphaned-delete-outcome"]').text()).toContain('Nothing was deleted.')
    expect(rowIris(wrapper, 'components')).toEqual([COMPONENT])
    expect(rowIris(wrapper, 'componentGroups')).toEqual([])
  })

  test('a failed row delete keeps the row and shows its error', async () => {
    mockDeleteOrphans.mockRejectedValue(statusError(500))
    const wrapper = await setup()
    await click(wrapper, 'Delete', 'orphaned-section-componentGroups')
    expect(rowIris(wrapper, 'componentGroups')).toEqual([GROUP])
    expect(wrapper.find('[data-testid="orphaned-section-componentGroups"]').text()).toContain('It could not be deleted (500).')
    expect(wrapper.find('[data-testid="orphaned-delete-outcome"]').exists()).toBe(false)
  })

  test('delete all in a section sends only that section, and a failure shows on the section', async () => {
    mockDeleteOrphans.mockRejectedValue(statusError(422))
    const wrapper = await setup()
    await click(wrapper, 'Delete all', 'orphaned-section-components')
    expect(mockDeleteOrphans).toHaveBeenCalledWith({ iris: [COMPONENT] })
    expect(rowIris(wrapper, 'components')).toEqual([COMPONENT])
    expect(wrapper.find('[data-testid="orphaned-section-components"]').text()).toContain('They could not be deleted (422).')
  })

  test('delete everything asks the API for everything and is unavailable once the re-read report is empty', async () => {
    const wrapper = await setup()
    mockFetchReport.mockResolvedValue(report({ components: [], componentPositions: [], componentGroups: [] }))
    await click(wrapper, 'Delete everything')
    expect(mockDeleteOrphans).toHaveBeenCalledWith({ all: true })
    expect(button(wrapper, 'Delete everything')!.attributes('aria-disabled')).toBe('true')
  })

  test('a failed delete everything keeps every row and shows the error', async () => {
    mockDeleteOrphans.mockRejectedValue(statusError(403))
    const wrapper = await setup()
    await click(wrapper, 'Delete everything')
    expect(wrapper.find('[data-testid="orphaned-error"]').text()).toContain('The orphaned resources could not be deleted (403). Please try again.')
    expect(rowIris(wrapper, 'components')).toEqual([COMPONENT])
  })

  describe('files', () => {
    const FILES = 'orphaned-files'

    function block(wrapper: Wrapper) {
      return wrapper.find(`[data-testid="${FILES}"]`)
    }

    function fileRows(wrapper: Wrapper, section: string) {
      return wrapper.find(`[data-testid="orphaned-files-section-${section}"]`).findAll('[data-testid="orphaned-file-row"]').map(el => el.text())
    }

    test('are reported below the component report, with their own last scan time', async () => {
      const wrapper = await setup()
      expect(block(wrapper).find('h2').text()).toBe('Files')
      expect(block(wrapper).find('[data-testid="orphaned-files-summary"]').text()).toContain('Last scanned 24 Sep 2026')
      expect(wrapper.find('[data-testid="orphaned-summary"]').text()).toContain('Last scanned 25 Sep 2026')
    })

    test('before any file scan it says so plainly and offers a file scan', async () => {
      mockFetchFileReport.mockRejectedValue(statusError(404))
      const wrapper = await setup()
      expect(block(wrapper).find('[data-testid="orphaned-files-no-scan"]').text()).toContain('No file scan has been run yet.')
      expect(button(wrapper, 'Scan files', FILES)).toBeDefined()
      expect(block(wrapper).find('[data-testid="orphaned-files-error"]').exists()).toBe(false)
      expect(block(wrapper).find('[data-testid="orphaned-files-section-orphaned"]').exists()).toBe(false)
    })

    test('a file report failure is shown in the files block and leaves the component report alone', async () => {
      mockFetchFileReport.mockRejectedValue(statusError(500))
      const wrapper = await setup()
      expect(block(wrapper).find('[data-testid="orphaned-files-error"]').text()).toContain('The report could not be loaded (500). Please try again.')
      expect(rowIris(wrapper, 'components')).toEqual([COMPONENT])
    })

    test('lists orphaned files with their adapter and path, then missing files with the resource that points at them', async () => {
      const wrapper = await setup()
      const headings = block(wrapper).findAll('h3').map(el => el.text())
      expect(headings).toEqual(['Orphaned files (2)', 'Unknown files (1)', 'Missing files (1)', 'Invalid files (1)'])
      expect(fileRows(wrapper, 'orphaned')).toEqual([
        expect.stringContaining('files/a.png'),
        expect.stringContaining('files/b.pdf'),
      ])
      expect(fileRows(wrapper, 'orphaned')[1]).toContain('s3')
      const missing = fileRows(wrapper, 'missing')[0]
      expect(missing).toContain('/component/images/i1')
      expect(missing).toContain('local')
      expect(missing).toContain('files/gone.png')
      expect(block(wrapper).find('[data-testid="orphaned-files-section-missing"]').text()).toContain('The file each of these points to does not exist in storage.')
    })

    test('empty lists say so', async () => {
      mockFetchFileReport.mockResolvedValue(fileReport({ orphanedFiles: [], unknownFiles: [], missingFiles: [] }))
      const wrapper = await setup()
      expect(block(wrapper).text()).toContain('No orphaned files.')
      expect(block(wrapper).text()).toContain('No missing files.')
      expect(block(wrapper).text()).toContain('No unknown files.')
      expect(button(wrapper, 'Delete all', 'orphaned-files-section-orphaned')).toBeUndefined()
      expect(button(wrapper, 'Delete everything', FILES)!.attributes('aria-disabled')).toBe('true')
    })

    test('unknown files are listed with their adapter and path, explained, and have no buttons but Copy path', async () => {
      const wrapper = await setup()
      const section = wrapper.find('[data-testid="orphaned-files-section-unknown"]')
      expect(fileRows(wrapper, 'unknown')).toEqual([expect.stringContaining('files/logo.png')])
      expect(fileRows(wrapper, 'unknown')[0]).toContain('local')
      expect(section.text()).toContain('do not look like files the CWA uploaded')
      expect(section.text()).toContain('exclude their location in the API\'s health_check.uploadable.excluded_paths.')
      expect(section.findAll('button').map(b => b.attributes('aria-label'))).toEqual(['Copy path files/logo.png'])
    })

    test('missing files offer View and never Delete', async () => {
      const wrapper = await setup()
      const section = wrapper.find('[data-testid="orphaned-files-section-missing"]')
      expect(section.findAll('button').map(b => b.attributes('aria-label'))).toEqual(['Copy ID /component/images/i1', 'Copy path files/gone.png', 'View /component/images/i1'])
    })

    test('invalid files show a link to each resource in the admin, the field, path, adapter and every violation', async () => {
      const second = { ...INVALID, resource: '/component/images/i3', violations: ['Too wide.'] }
      mockFetchFileReport.mockResolvedValue(fileReport({ invalidFiles: [INVALID, second] }))
      const wrapper = await setup()
      const section = wrapper.find('[data-testid="orphaned-files-section-invalid"]')
      expect(section.find('h3').text()).toBe('Invalid files (2)')
      expect(section.text()).toContain('These files are in use but break their upload field\'s current rules, so they are never deleted from here. Open the resource and upload a replacement.')
      const rows = section.findAll('[data-testid="orphaned-file-row"]')
      expect(rows).toHaveLength(2)
      const links = section.findAllComponents({ name: 'NuxtLink' })
      expect(links.map(link => link.props('to'))).toEqual([
        { name: '_cwa-resource-page', params: { cwaPage0: INVALID.resource } },
        { name: '_cwa-resource-page', params: { cwaPage0: second.resource } },
      ])
      expect(links[0]!.text()).toBe(INVALID.resource)
      const first = rows[0]!
      expect(first.text()).toContain('imageFile')
      expect(first.text()).toContain('files/huge.png')
      expect(first.text()).toContain('s3')
      expect(first.findAll('li').map(li => li.text())).toEqual(['The image is too large.', 'The mime type is invalid.'])
      expect(rows[1]!.findAll('li').map(li => li.text())).toEqual(['Too wide.'])
    })

    test('invalid files offer neither Delete nor View', async () => {
      const wrapper = await setup()
      const section = wrapper.find('[data-testid="orphaned-files-section-invalid"]')
      expect(section.findAll('[data-testid="orphaned-file-row"]')).toHaveLength(1)
      expect(section.findAll('button').map(b => b.attributes('aria-label'))).toEqual(['Copy ID /component/images/i2', 'Copy path files/huge.png'])
    })

    test('no invalid files says so', async () => {
      mockFetchFileReport.mockResolvedValue(fileReport({ invalidFiles: [] }))
      const wrapper = await setup()
      const section = wrapper.find('[data-testid="orphaned-files-section-invalid"]')
      expect(section.find('h3').text()).toBe('Invalid files (0)')
      expect(section.text()).toContain('No invalid files.')
    })

    test('view on a missing file shows the resource data', async () => {
      mockFetch.mockReturnValue({ response: Promise.resolve({ _data: { '@id': MISSING.resource, 'alt': 'broken' } }) })
      const wrapper = await setup()
      await click(wrapper, 'View', 'orphaned-files-section-missing')
      expect(mockFetch).toHaveBeenCalledWith({ path: `${MISSING.resource}?published=true`, noQuery: true })
      expect(wrapper.find('[data-testid="orphaned-files-section-missing"] pre').text()).toContain('"alt": "broken"')
    })

    test('scan files requests a file scan only and shows the new file report', async () => {
      const wrapper = await setup()
      mockFetchFileReport.mockResolvedValue(fileReport({ generatedAt: '2026-09-26T10:00:00+00:00', orphanedFiles: [] }))
      await click(wrapper, 'Scan files', FILES)
      expect(mockRequestFileScan).toHaveBeenCalledTimes(1)
      expect(mockRequestScan).not.toHaveBeenCalled()
      expect(block(wrapper).find('[data-testid="orphaned-files-summary"]').text()).toContain('26 Sep 2026')
      expect(fileRows(wrapper, 'orphaned')).toEqual([])
    })

    test('deleting a file asks first, and a cancel sends nothing', async () => {
      mockReveal.mockResolvedValue({ isCanceled: true })
      const wrapper = await setup()
      await click(wrapper, 'Delete', 'orphaned-files-section-orphaned')
      expect(mockReveal).toHaveBeenCalledTimes(1)
      expect(mockDeleteOrphanedFiles).not.toHaveBeenCalled()
      expect(fileRows(wrapper, 'orphaned')).toHaveLength(2)
    })

    test('a confirmed delete sends that path, shows the re-read report and the outcome with each reason', async () => {
      const wrapper = await setup()
      mockDeleteOrphanedFiles.mockResolvedValue({
        deleted: [ORPHAN_FILE],
        rejected: [{ path: 'files/x.png', reason: 'not_orphaned' }, { path: 'files/y.png', reason: 'not_found' }, { path: 'files/z.png', reason: 'delete_failed' }],
      })
      mockFetchFileReport.mockResolvedValue(fileReport({ orphanedFiles: [ORPHAN_FILE_S3] }))
      await click(wrapper, 'Delete', 'orphaned-files-section-orphaned')
      expect(mockDeleteOrphanedFiles).toHaveBeenCalledWith({ paths: ['files/a.png'] })
      expect(mockDeleteOrphans).not.toHaveBeenCalled()
      expect(fileRows(wrapper, 'orphaned')).toEqual([expect.stringContaining('files/b.pdf')])
      const outcome = wrapper.find('[data-testid="orphaned-files-delete-outcome"]')
      expect(outcome.text()).toContain('Deleted 1 file.')
      expect(outcome.findAll('li').map(li => [li.findComponent(CopyableText).text(), li.findAll('span').at(-1)!.text()])).toEqual([
        ['files/x.png', 'Kept: something references it again.'],
        ['files/y.png', 'Already gone.'],
        ['files/z.png', 'Could not be deleted from storage.'],
      ])
      expect(wrapper.find('[data-testid="orphaned-delete-outcome"]').exists()).toBe(false)
    })

    test('delete all sends the listed paths and delete everything asks for every orphaned file', async () => {
      const wrapper = await setup()
      await click(wrapper, 'Delete all', 'orphaned-files-section-orphaned')
      await click(wrapper, 'Delete everything', FILES)
      expect(mockDeleteOrphanedFiles.mock.calls.map(call => call[0])).toEqual([
        { paths: ['files/a.png', 'files/b.pdf'] },
        { all: true },
      ])
      expect(mockDeleteOrphans).not.toHaveBeenCalled()
    })

    test('a failed delete everything shows its error in the files block', async () => {
      mockDeleteOrphanedFiles.mockRejectedValue(statusError(403))
      const wrapper = await setup()
      await click(wrapper, 'Delete everything', FILES)
      expect(block(wrapper).find('[data-testid="orphaned-files-error"]').text()).toContain('The orphaned files could not be deleted (403). Please try again.')
    })

    test('a failed row delete shows its error on the row', async () => {
      mockDeleteOrphanedFiles.mockRejectedValue(statusError(500))
      const wrapper = await setup()
      await click(wrapper, 'Delete', 'orphaned-files-section-orphaned')
      expect(wrapper.find('[data-testid="orphaned-files-section-orphaned"]').text()).toContain('It could not be deleted (500).')
    })
  })
})
