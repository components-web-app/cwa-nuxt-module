// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, reactive, ref } from 'vue'
import { axe } from '../../../../../../test/utils/axe'
import { drawsOpenLine, drawsOpenState, failingInk, shownColour, shownFill } from '../../../../../../test/utils/kit-css'
import { drawsFocusRing } from '../../../../../../test/utils/focus-ring'
import { announceKey } from '../ui/field-keys'
import BarSummary from './BarSummary.vue'
import Input from '../../ui/Input.vue'
import { fakeFieldModel } from '../../../../../../playground/app/kit/fake-field-model'
import { openBarStatus, registerInlineEditor, showBarIssue } from '#cwa/admin/editing/inline-editors'
import { registerBarFields } from '#cwa/admin/saving/write-violations'
import { useCwaFieldSaver } from '#cwa/composables/cwa-field-saver'
import { formatDateTime } from '#cwa/resources/date-time-input'
import { NEW_RESOURCE_IRI } from '#cwa/storage/stores/resources/state'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'

const iri = ref('/component/c1')
const requestCount = ref(0)
const data = ref<Record<string, any>>({})
const fieldStates = reactive<Record<string, CwaFieldState>>({})
const stackState = reactive<Record<string, any>>({})
const updateResource = vi.fn()

const cwa = await vi.hoisted(async () => ({ services: new (await import('#cwa/cwa-services')).CwaServices() }))
vi.mock('#cwa/composables/cwa', () => ({
  useCwa: () => Object.assign(cwa, {
    admin: {
      resourceStackManager: {
        currentIri: iri,
        getState: (key: string) => stackState[key],
        setState: (key: string, value: any) => {
          stackState[key] = value
        },
      },
    },
    resources: {
      findAllPublishableIris: (each: string) => [each],
      isIriPublishableEquivalent: () => false,
      getResource: () => ({ value: { data: data.value, fieldStates } }),
    },
    resourcesManager: {
      requestCount,
      updateResource,
      registerPendingUpdate: () => () => {},
      storeResource: vi.fn(),
      setFieldState: (_iri: string, field: string, state?: CwaFieldState) => {
        if (state) {
          fieldStates[field] = state
        }
        else {
          delete fieldStates[field]
        }
      },
    },
  }),
}))

enableAutoUnmount(afterEach)

const of = (status: CwaFieldState['status']): CwaFieldState => ({ status, waiting: false, slow: false })

function mountSummary(announce = vi.fn()) {
  const wrapper = mount(BarSummary, { global: { provide: { [announceKey as symbol]: announce } }, attachTo: document.body })
  return { wrapper, announce, summary: () => wrapper.get('[data-testid="bar-summary"]') }
}

function draft(publishedAt?: string) {
  data.value = { '@id': iri.value, publishedAt, '_metadata': { publishable: { published: false } } }
}

describe('BarSummary (#459)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-09-25T12:00:00Z') })
    draft()
  })
  afterEach(() => {
    vi.useRealTimers()
    iri.value = '/component/c1'
    requestCount.value = 0
    for (const key of Object.keys(fieldStates)) {
      delete fieldStates[key]
    }
    for (const key of Object.keys(stackState)) {
      delete stackState[key]
    }
    updateResource.mockReset()
  })

  function inPageEditor(field = 'title', label?: string) {
    const element = document.createElement('h1')
    document.body.append(element)
    const retry = vi.fn(async () => {})
    const reset = vi.fn(async () => {})
    const unregisterEditor = registerInlineEditor(cwa, {
      key: { iri: () => iri.value, field },
      element: () => element,
      enabled: () => true,
      focus: vi.fn(),
      model: { model: ref('Mine'), remoteChange: ref(undefined), retry, reset },
      label,
    })
    const unregister = () => {
      unregisterEditor()
      element.remove()
    }
    return { retry, reset, unregister }
  }

  function failed(message?: string): CwaFieldState {
    return { status: 'error', waiting: false, slow: false, error: message ? { kind: 'server', message } : undefined }
  }

  const popover = () => document.querySelector<HTMLElement>('[data-testid="bar-summary-popover"]')
  const retryButton = () => popover()?.querySelector<HTMLElement>('[data-testid="field-status-retry"]')
  const resetButton = () => popover()?.querySelector<HTMLElement>('[data-testid="field-status-reset"]')

  test('an error from an in-page editor opens from the status: a popover naming the field and the reason, with Retry and Reset, and no field shown', async () => {
    const editor = inPageEditor('title', 'Title')
    fieldStates.title = failed('The server is unavailable.')
    const { wrapper, summary } = mountSummary()
    await nextTick()

    expect(summary().attributes('aria-label')).toBe('1 not saved, Retry or Reset')
    expect(summary().attributes('aria-haspopup')).toBe('dialog')
    expect(summary().attributes('aria-expanded')).toBe('false')
    expect(drawsOpenState(summary().element)).toBe(false)
    await summary().trigger('click')
    await vi.advanceTimersByTimeAsync(50)

    expect(wrapper.emitted('show')).toBeUndefined()
    expect(summary().attributes('aria-expanded')).toBe('true')
    expect(drawsOpenState(summary().element)).toBe(true)
    expect(drawsOpenLine(summary().element)).toBe(true)
    expect(popover()?.getAttribute('aria-label')).toBe('Title: not saved')
    expect(popover()?.textContent).toContain('Title: not saved')
    expect(popover()?.textContent).toContain('The server is unavailable.')
    expect(retryButton()).toBeTruthy()
    expect(resetButton()).toBeTruthy()
    editor.unregister()
  })

  test('Retry sends the field again through its editor\'s model, closes the popover and leaves focus on the status', async () => {
    const editor = inPageEditor()
    fieldStates.title = failed()
    const { summary } = mountSummary()
    await nextTick()
    await summary().trigger('click')
    await vi.advanceTimersByTimeAsync(50)

    expect(popover()?.textContent).toContain('title: not saved')
    expect(popover()?.textContent).toContain('The server couldn’t save this.')
    retryButton()!.click()
    await vi.advanceTimersByTimeAsync(50)

    expect(editor.retry).toHaveBeenCalledOnce()
    expect(editor.reset).not.toHaveBeenCalled()
    expect(popover()).toBeNull()
    expect(document.activeElement).toBe(summary().element)
    editor.unregister()
  })

  test.each(['mouse', 'touch'])('clicking the status again closes an in-page editor\'s error popover, the press moving focus to the status as a browser does, or to the area around it as a tap in Safari does (%s)', async (pointerType) => {
    const editor = inPageEditor()
    fieldStates.title = failed()
    const { summary } = mountSummary()
    await nextTick()
    const press = async () => {
      const button = summary().element as HTMLButtonElement
      button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType }))
      if (pointerType === 'mouse') {
        button.focus()
      }
      else {
        button.parentElement!.tabIndex = 0
        button.parentElement!.focus()
      }
      await flushPromises()
      await summary().trigger('click')
      await vi.advanceTimersByTimeAsync(50)
    }

    await press()
    expect(popover()?.textContent).toContain('title: not saved')
    expect(summary().attributes('aria-expanded')).toBe('true')

    await press()
    expect(popover()).toBeNull()
    expect(summary().attributes('aria-expanded')).toBe('false')
    expect(editor.retry).not.toHaveBeenCalled()

    await press()
    expect(popover()?.textContent).toContain('title: not saved')
    editor.unregister()
  })

  test('Reset puts the field back through its editor\'s model and sends nothing', async () => {
    const editor = inPageEditor()
    fieldStates.title = failed()
    const { summary } = mountSummary()
    await nextTick()
    await summary().trigger('click')
    await vi.advanceTimersByTimeAsync(50)

    resetButton()!.click()
    await vi.advanceTimersByTimeAsync(50)

    expect(editor.reset).toHaveBeenCalledOnce()
    expect(editor.retry).not.toHaveBeenCalled()
    expect(popover()).toBeNull()
    editor.unregister()
  })

  test('Escape from a failed in-page editor opens the popover with focus on Retry, and only for a field that has failed', async () => {
    const editor = inPageEditor('title', 'Title')
    fieldStates.title = failed()
    const { summary } = mountSummary()
    await nextTick()

    expect(openBarStatus(cwa, 'body')).toBe(false)
    expect(popover()).toBeNull()

    expect(openBarStatus(cwa, 'title')).toBe(true)
    await vi.advanceTimersByTimeAsync(50)

    expect(summary().attributes('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(retryButton())
    editor.unregister()
  })

  test('stops being where an in-page editor\'s Escape goes once unmounted', async () => {
    const editor = inPageEditor()
    fieldStates.title = failed()
    const { wrapper } = mountSummary()
    await nextTick()

    wrapper.unmount()
    expect(openBarStatus(cwa, 'title')).toBe(false)
    editor.unregister()
  })

  test('a conflict on a field an in-page editor holds still shows the field, and Escape there opens nothing', async () => {
    const editor = inPageEditor()
    fieldStates.title = of('conflict')
    const { wrapper, summary } = mountSummary()
    await nextTick()

    expect(openBarStatus(cwa, 'title')).toBe(false)
    await summary().trigger('click')
    await vi.advanceTimersByTimeAsync(50)

    expect(wrapper.emitted('show')).toEqual([['title']])
    expect(popover()).toBeNull()
    editor.unregister()
  })

  test('an error with no in-page editor still shows the field in the bar, whose own status popover has Retry and Reset', async () => {
    fieldStates.title = failed()
    const { wrapper, summary } = mountSummary()
    await nextTick()

    expect(summary().attributes('aria-label')).toBe('1 not saved, show the field')
    await summary().trigger('click')
    await vi.advanceTimersByTimeAsync(50)

    expect(wrapper.emitted('show')).toEqual([['title']])
    expect(popover()).toBeNull()
  })

  describe('a Publish that a failed save or a conflict holds back opens what the status click opens', () => {
    let unregisterBar: (() => void) | undefined
    afterEach(() => {
      unregisterBar?.()
      unregisterBar = undefined
    })

    function barHolds(fields: string[]) {
      unregisterBar = registerBarFields(cwa as never, { iri: () => iri.value, fields: () => fields, show: vi.fn() })
    }

    test('a conflict on a bar field shows that field, as clicking the status does', async () => {
      fieldStates.title = of('conflict')
      const { wrapper } = mountSummary()
      await nextTick()

      expect(showBarIssue(cwa)).toBe(true)
      await vi.advanceTimersByTimeAsync(50)

      expect(wrapper.emitted('show')).toEqual([['title']])
      expect(popover()).toBeNull()
    })

    test('a conflict on a field saved through the site\'s server opens its Use theirs and Keep mine, with Use theirs focused', async () => {
      let saver!: ReturnType<typeof useCwaFieldSaver>
      mount(defineComponent({
        setup() {
          saver = useCwaFieldSaver(iri, 'body', { flush: async () => false, label: 'Body' })
          return () => null
        },
      }))
      const { wrapper } = mountSummary()
      saver.pending()
      saver.conflict({ user: { id: '/_/users/sam', name: 'Sam', isSelf: false }, value: 'Restored text', keepMine: vi.fn(), loadNew: vi.fn() })
      await vi.dynamicImportSettled()
      await flushPromises()

      expect(showBarIssue(cwa)).toBe(true)
      await vi.advanceTimersByTimeAsync(50)

      expect(wrapper.emitted('show')).toBeUndefined()
      expect(popover()?.getAttribute('aria-label')).toBe('Body: changed by Sam')
      expect(document.activeElement).toBe(popover()?.querySelector('[data-testid="field-status-theirs"]'))
    })

    test('a failed save of an in-page editor opens its Retry and Reset, with Retry focused', async () => {
      const editor = inPageEditor('title', 'Title')
      fieldStates.title = failed('The server is unavailable.')
      const { wrapper } = mountSummary()
      await nextTick()

      expect(showBarIssue(cwa)).toBe(true)
      await vi.advanceTimersByTimeAsync(50)

      expect(wrapper.emitted('show')).toBeUndefined()
      expect(popover()?.getAttribute('aria-label')).toBe('Title: not saved')
      expect(resetButton()).toBeTruthy()
      expect(document.activeElement).toBe(retryButton())
      editor.unregister()
    })

    test('with a failed save and a conflict, the conflict opens first', async () => {
      fieldStates.title = failed()
      fieldStates.body = of('conflict')
      const { wrapper } = mountSummary()
      await nextTick()

      showBarIssue(cwa)

      expect(wrapper.emitted('show')).toEqual([['body']])
    })

    test('of fields with the same trouble, the first in the bar\'s tab order opens, not the first to fail', async () => {
      barHolds(['alt', 'caption', 'file'])
      fieldStates.file = failed()
      fieldStates.caption = failed()
      fieldStates.notInBar = failed()
      const { wrapper } = mountSummary()
      await nextTick()

      showBarIssue(cwa)

      expect(wrapper.emitted('show')).toEqual([['caption']])
    })

    test('with nothing to fix, or no status mounted, nothing opens', async () => {
      const { wrapper } = mountSummary()
      await nextTick()

      expect(showBarIssue(cwa)).toBe(false)
      expect(wrapper.emitted('show')).toBeUndefined()
      wrapper.unmount()
      fieldStates.title = of('conflict')
      expect(showBarIssue(cwa)).toBe(false)
    })
  })

  describe('a field an editor saves through the site\'s server (useCwaFieldSaver)', () => {
    function serverSavedField(label?: string) {
      let saver!: ReturnType<typeof useCwaFieldSaver>
      mount(defineComponent({
        setup() {
          saver = useCwaFieldSaver(iri, 'body', { flush: async () => false, label })
          return () => null
        },
      }))
      return saver
    }

    test('shows its save as saving, then as saved', async () => {
      const saver = serverSavedField('Body')
      const { summary } = mountSummary()
      saver.pending()
      saver.saving()
      await vi.dynamicImportSettled()
      await flushPromises()

      expect(summary().text()).toBe('Saving…')
      saver.saved()
      await vi.dynamicImportSettled()
      await flushPromises()
      await vi.advanceTimersByTimeAsync(300)
      expect(summary().text()).toBe('Saved')
    })

    test('a failure opens from the status naming the field by its label, and Retry calls the editor\'s retry', async () => {
      const retry = vi.fn()
      const saver = serverSavedField('Body')
      const { wrapper, summary } = mountSummary()
      saver.pending()
      saver.failed('The server could not reach the API.', retry)
      await vi.dynamicImportSettled()
      await flushPromises()

      expect(summary().attributes('aria-label')).toBe('1 not saved, Retry or Reset')
      await summary().trigger('click')
      await vi.advanceTimersByTimeAsync(50)

      expect(wrapper.emitted('show')).toBeUndefined()
      expect(popover()?.textContent).toContain('Body: not saved')
      expect(popover()?.textContent).toContain('The server could not reach the API.')
      retryButton()!.click()
      await vi.advanceTimersByTimeAsync(50)

      expect(retry).toHaveBeenCalledOnce()
      expect(popover()).toBeNull()
    })

    test('a failure with no retry offers only Reset, which clears it', async () => {
      const saver = serverSavedField()
      const { summary } = mountSummary()
      saver.failed('Not saved')
      await vi.dynamicImportSettled()
      await flushPromises()
      await summary().trigger('click')
      await vi.advanceTimersByTimeAsync(50)

      expect(popover()?.textContent).toContain('body: not saved')
      expect(retryButton()).toBeFalsy()
      resetButton()!.click()
      await vi.dynamicImportSettled()
      await flushPromises()

      expect(fieldStates.body).toBeUndefined()
      expect(summary().attributes('aria-label')).not.toContain('not saved')
    })

    describe('a version changed from outside while it holds typing not saved yet (conflict)', () => {
      async function conflicted() {
        const keepMine = vi.fn()
        const loadNew = vi.fn()
        const saver = serverSavedField('Body')
        const mounted = mountSummary()
        saver.pending()
        saver.conflict({ user: { id: '/_/users/sam', name: 'Sam', isSelf: false }, value: 'Restored text', keepMine, loadNew })
        await vi.dynamicImportSettled()
        await flushPromises()
        await mounted.summary().trigger('click')
        await vi.advanceTimersByTimeAsync(50)
        return { ...mounted, saver, keepMine, loadNew }
      }
      const theirsButton = () => popover()?.querySelector<HTMLElement>('[data-testid="field-status-theirs"]')
      const mineButton = () => popover()?.querySelector<HTMLElement>('[data-testid="field-status-mine"]')

      test('opens from the status with the module\'s Use theirs and Keep mine, naming the field and who changed it', async () => {
        const { wrapper, summary } = await conflicted()

        expect(wrapper.emitted('show')).toBeUndefined()
        expect(summary().attributes('aria-label')).toBe('1 conflict, Use theirs or Keep mine')
        expect(popover()?.getAttribute('aria-label')).toBe('Body: changed by Sam')
        expect(popover()?.textContent).toContain('Sam changed this while you were editing.')
        expect(popover()?.textContent).toContain('Restored text')
        expect(theirsButton()?.textContent).toContain('Use Sam’s')
        expect(mineButton()?.textContent).toContain('Keep mine')
        expect(document.activeElement).toBe(theirsButton())
        vi.useRealTimers()
        expect(await axe(document.body)).toHaveNoViolations()
      })

      test('Use theirs runs the editor\'s loadNew and clears it', async () => {
        const { summary, keepMine, loadNew } = await conflicted()
        theirsButton()!.click()
        await vi.dynamicImportSettled()
        await flushPromises()

        expect(loadNew).toHaveBeenCalledOnce()
        expect(keepMine).not.toHaveBeenCalled()
        expect(popover()).toBeNull()
        expect(fieldStates.body?.status).not.toBe('conflict')
        expect(summary().attributes('aria-label')).not.toContain('conflict')
      })

      test('Keep mine runs the editor\'s keepMine and clears it', async () => {
        const { keepMine, loadNew } = await conflicted()
        mineButton()!.click()
        await vi.dynamicImportSettled()
        await flushPromises()

        expect(keepMine).toHaveBeenCalledOnce()
        expect(loadNew).not.toHaveBeenCalled()
        expect(popover()).toBeNull()
        expect(fieldStates.body?.status).not.toBe('conflict')
      })
    })
  })

  const DRAFT_ABOUT = 'This is unpublished, so only content administrators can see it. Publish it when you are ready for it to go live.'
  const LIVE_DRAFT_ABOUT = 'These changes are unpublished, so visitors still see the live version and only content administrators see this draft. Publish it when you are ready for the changes to go live.'
  const LIVE_ABOUT = 'This is live, so visitors can see it. Your changes are saved as a draft, which goes live when you publish it.'

  test.each([
    ['a draft', () => draft(), 'Draft', DRAFT_ABOUT],
    ['a draft of a live component', () => {
      data.value = { '@id': iri.value, 'publishedResource': '/component/live', '_metadata': { publishable: { published: false } } }
    }, 'Draft', LIVE_DRAFT_ABOUT],
    ['a live resource', () => {
      data.value = { '@id': iri.value, '_metadata': { publishable: { published: true } } }
    }, 'Live', LIVE_ABOUT],
    ['a component not added yet', () => {
      iri.value = NEW_RESOURCE_IRI
    }, 'New', 'This component has not been added yet. Add it to place it on the page.'],
    ['a component group', () => {
      iri.value = '/_/component_groups/g1'
      data.value = { '@id': iri.value, '_metadata': {} }
    }, 'Group', 'A component group holds the components placed in it. It isn\'t published itself: each of its components is published on its own.'],
    ['a resource that is not published separately', () => {
      iri.value = '/_/component_positions/p1'
      data.value = { '@id': iri.value, '_metadata': {} }
    }, 'Saved', 'All changes are saved. This has no separate live version, so visitors see changes as soon as they are saved.'],
  ])('at rest, %s shows only its status word, is named by it, and opens a popover explaining it', async (_label, given, word, about) => {
    given()
    const { summary, wrapper } = mountSummary()

    expect(summary().element.tagName).toBe('BUTTON')
    expect(summary().attributes('aria-label')).toBe(`Status: ${word}`)
    expect(summary().text()).toBe(word)
    expect(summary().attributes('aria-expanded')).toBe('false')
    expect(popover()).toBeNull()

    await summary().trigger('click')
    await nextTick()

    expect(popover()?.getAttribute('aria-label')).toBe(word)
    expect(popover()?.querySelector('p')?.textContent?.trim()).toBe(about)
    expect(document.getElementById(popover()!.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe(about)
    expect(summary().attributes('aria-expanded')).toBe('true')
    expect(wrapper.emitted('show')).toBeUndefined()
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0)
  })

  test.each([
    ['a scheduled draft', () => draft('2026-10-01T08:00:00Z'), (date: string) => `This is unpublished until ${date}, when it goes live. Until then only content administrators can see it.`],
    ['a scheduled draft of a live component', () => {
      data.value = { '@id': iri.value, 'publishedAt': '2026-10-01T08:00:00Z', 'publishedResource': '/component/live', '_metadata': { publishable: { published: false } } }
    }, (date: string) => `Visitors see the live version until ${date}, when these changes go live. Until then only content administrators see this draft.`],
  ])('%s reads Scheduled and its popover names the date as the date picker shows it', async (_label, given, about) => {
    given()
    const { summary } = mountSummary()

    expect(summary().attributes('aria-label')).toBe('Status: Scheduled')
    expect(summary().text()).toBe('Scheduled')
    await summary().trigger('click')
    await nextTick()

    expect(popover()?.querySelector('p')?.textContent?.trim()).toBe(about(formatDateTime('2026-10-01T08:00:00Z')))
  })

  test('a draft\'s dot is orange, as its dot on the page and its outline are, so it never looks switched off once saved', () => {
    draft()
    const { summary } = mountSummary()
    expect(shownColour(summary().element.querySelector('[data-glyph="draft"]')!)).toBe('warning')
  })

  test.each([
    ['Draft', () => draft(), 'warning-on-info'],
    ['Scheduled', () => draft('2026-10-01T08:00:00Z'), 'accent-on-info'],
    ['Live', () => {
      data.value = { '@id': iri.value, '_metadata': { publishable: { published: true } } }
    }, 'success-on-info'],
    ['New', () => {
      iri.value = NEW_RESOURCE_IRI
    }, 'muted-on-info'],
    ['Group', () => {
      iri.value = '/_/component_groups/g1'
      data.value = { '@id': iri.value, '_metadata': {} }
    }, 'muted-on-info'],
    ['Saved', () => {
      iri.value = '/_/component_positions/p1'
      data.value = { '@id': iri.value, '_metadata': {} }
    }, 'success-on-info'],
  ])('%s explains itself on the dark info panel in both themes: its glyph in a colour made for the panel, white text and a white Close, each passing on it (#461)', async (word, given, glyphColour) => {
    given()
    const { summary } = mountSummary()

    await summary().trigger('click')
    await nextTick()

    const panel = popover()!
    expect(panel.getAttribute('aria-label')).toBe(word)
    expect(shownFill(panel)).toBe('surface-info')
    expect(shownColour(panel.querySelector('[data-glyph]')!)).toBe(glyphColour)
    expect(shownColour(panel.querySelector('p')!)).toBe('white')
    expect(shownColour(panel.querySelector('button[aria-label="Close"] svg')!)).toBe('white')
    expect(failingInk(panel)).toEqual([])
  })

  test.each(['mouse', 'touch'])('the explanation is the info panel, and clicking the status again closes it, the press moving focus to the status as a browser does, or to the area around it as a tap in Safari does (%s)', async (pointerType) => {
    draft()
    const { summary } = mountSummary()
    const press = async () => {
      const button = summary().element as HTMLButtonElement
      button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType }))
      if (pointerType === 'mouse') {
        button.focus()
      }
      else {
        button.parentElement!.tabIndex = 0
        button.parentElement!.focus()
      }
      await flushPromises()
      await summary().trigger('click')
      await flushPromises()
    }

    await press()
    expect(popover()?.classList).toContain('cwa:bg-surface-info')
    expect(popover()?.classList).toContain('cwa:ring-white/15')
    expect(summary().attributes('aria-expanded')).toBe('true')
    await vi.advanceTimersByTimeAsync(0)

    await press()
    expect(popover()).toBeNull()
    expect(summary().attributes('aria-expanded')).toBe('false')
  })

  test('from the keyboard, Enter opens the explanation, and Escape or its Close closes it with focus back on the status', async () => {
    draft()
    const { summary } = mountSummary()
    summary().element.focus()

    await summary().trigger('click')
    await flushPromises()
    expect(popover()).not.toBeNull()
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(popover()).toBeNull()
    expect(document.activeElement).toBe(summary().element)

    await summary().trigger('click')
    await flushPromises()
    popover()!.querySelector<HTMLElement>('[aria-label="Close"]')!.click()
    await flushPromises()
    expect(popover()).toBeNull()
    expect(document.activeElement).toBe(summary().element)
  })

  test('Close on an in-page editor\'s error popover closes it with focus back on the status, and it stays closed', async () => {
    const editor = inPageEditor('title', 'Title')
    fieldStates.title = failed()
    const { summary } = mountSummary()
    await nextTick()
    await summary().trigger('click')
    await vi.advanceTimersByTimeAsync(50)

    popover()!.querySelector<HTMLElement>('[aria-label="Close"]')!.click()
    await vi.advanceTimersByTimeAsync(400)

    expect(popover()).toBeNull()
    expect(summary().attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(summary().element)
    editor.unregister()
  })

  describe('beside a field in error, only one status popover shows (#461)', () => {
    function mountWithField() {
      const model = fakeFieldModel<string>('Mine', 'error')
      const wrapper = mount(defineComponent({
        setup: () => () => h('div', [h(Input, { label: 'Heading', model }), h(BarSummary)]),
      }), { global: { provide: { [announceKey as symbol]: vi.fn() } }, attachTo: document.body })
      const box = wrapper.get('input').element.closest<HTMLElement>('.cwa\\:relative:not(.cwa\\:group\\/field)')!
      return { box, summary: () => wrapper.get('[data-testid="bar-summary"]') }
    }

    const fieldPopover = () => document.querySelector('[data-testid="field-status-popover"]')

    test('hovering the field while the status explanation is open closes the explanation and shows the field\'s popover', async () => {
      draft()
      const { box, summary } = mountWithField()
      await flushPromises()
      await summary().trigger('click')
      await flushPromises()
      expect(popover()).not.toBeNull()

      box.dispatchEvent(new MouseEvent('mouseenter'))
      await vi.advanceTimersByTimeAsync(310)

      expect(fieldPopover()).not.toBeNull()
      expect(popover()).toBeNull()
      expect(summary().attributes('aria-expanded')).toBe('false')
    })

    test('opening the status explanation while the field\'s popover is open hides the field\'s', async () => {
      draft()
      const { box, summary } = mountWithField()
      await flushPromises()
      box.dispatchEvent(new MouseEvent('mouseenter'))
      await vi.advanceTimersByTimeAsync(310)
      expect(fieldPopover()).not.toBeNull()

      await summary().trigger('click')
      await flushPromises()

      expect(popover()).not.toBeNull()
      expect(fieldPopover()).toBeNull()
    })
  })

  test('saving shows a spinner, announces "Saving…" only after a second, then holds over a short gap and says all changes saved', async () => {
    const { summary, announce } = mountSummary()

    requestCount.value = 1
    await nextTick()
    expect(summary().attributes('data-state')).toBe('saving')
    vi.advanceTimersByTime(900)
    expect(announce).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(announce).toHaveBeenCalledWith('Saving…')

    requestCount.value = 0
    await nextTick()
    vi.advanceTimersByTime(200)
    requestCount.value = 1
    await nextTick()
    requestCount.value = 0
    await nextTick()
    vi.advanceTimersByTime(250)
    await nextTick()
    expect(summary().attributes('data-state')).toBe('saving')
    vi.advanceTimersByTime(100)
    await nextTick()
    expect(summary().attributes('data-state')).toBe('saved')
    expect(announce).toHaveBeenLastCalledWith('All changes saved')
    vi.advanceTimersByTime(1200)
    await nextTick()
    expect(summary().attributes('data-state')).toBe('rest')
  })

  test('with fields to fix it is a button that counts them and shows the first conflict before any error', async () => {
    fieldStates.title = of('error')
    fieldStates.body = of('conflict')
    const { wrapper, summary } = mountSummary()
    await nextTick()

    expect(summary().element.tagName).toBe('BUTTON')
    expect(summary().attributes('aria-label')).toBe('1 conflict · 1 not saved, show the field')
    await summary().trigger('click')
    expect(wrapper.emitted('show')).toEqual([['body']])
  })

  test('a publish that failed reads as not published, never as all changes saved, is announced, and the status retries it', async () => {
    const { summary, announce } = mountSummary()

    requestCount.value = 1
    stackState.publishSaving = true
    await nextTick()
    stackState.publishSaving = false
    stackState.publishFailed = 'now'
    requestCount.value = 0
    await nextTick()
    vi.advanceTimersByTime(300)
    await nextTick()

    expect(announce).toHaveBeenLastCalledWith('Not published')
    expect(summary().attributes('data-state')).toBe('error')
    expect(summary().element.tagName).toBe('BUTTON')
    expect(summary().attributes('aria-label')).toBe('Not published, retry')
    expect(summary().text()).toContain('Not published · Retry')

    await summary().trigger('click')
    expect(updateResource).toHaveBeenCalledWith({ endpoint: '/component/c1', data: { publishedAt: 'now' }, retry: expect.any(Function), onHeld: expect.any(Function) })
  })

  test.each([[{}], [{ title: of('error') }]])('has no axe violations (%o)', async (states) => {
    Object.assign(fieldStates, states)
    const { wrapper } = mountSummary()
    await nextTick()

    vi.useRealTimers()
    expect(await axe(wrapper.element.parentElement as HTMLElement)).toHaveNoViolations()
  })

  test('has no axe violations with the explanation open', async () => {
    draft()
    const { summary } = mountSummary()
    await summary().trigger('click')
    await flushPromises()
    expect(popover()).not.toBeNull()

    vi.useRealTimers()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('the status draws its focus ring when focused from the keyboard', () => {
    expect(drawsFocusRing(mountSummary().summary().classes())).toBe(true)
  })
})
