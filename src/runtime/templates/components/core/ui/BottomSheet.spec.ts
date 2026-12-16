// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { axeBehindModal } from '../../../../../../test/utils/axe'
import { drag, onPhone, stubVisualViewport } from '../../../../../../test/utils/sheet-media'
import { shownFill } from '../../../../../../test/utils/kit-css'
import BottomSheet from './BottomSheet.vue'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function openSheet(props: Record<string, unknown> = {}) {
  const open = ref(true)
  const onApply = vi.fn()
  const onDiscard = vi.fn()
  const onClosed = vi.fn()
  const onPick = vi.fn()
  const shown = ref(true)
  const opener = ref<HTMLElement>()
  const Host = defineComponent({
    setup() {
      return () => h('div', [
        h('button', { ref: opener, type: 'button' }, 'Opener'),
        shown.value && h(BottomSheet, {
          'open': open.value,
          'onUpdate:open': (value: boolean) => {
            open.value = value
          },
          'label': 'Style',
          'returnTo': opener.value,
          'panelId': 'style-sheet',
          onApply,
          onDiscard,
          onClosed,
          ...props,
        }, {
          header: () => h('input', { 'aria-label': 'Search Style', 'data-sheet-focus': '', 'value': 'Dar' }),
          default: () => h('ul', [h('li', [h('button', { 'type': 'button', 'data-testid': 'pick', 'onClick': onPick }, 'Dark')]), h('li', 'Padding')]),
        }),
      ])
    },
  })
  const wrapper = mount(Host, { attachTo: document.body, global: { stubs: { transition: false } } })
  await flushPromises()
  const sheet = document.querySelector<HTMLElement>('[data-testid="sheet"]')!
  return { wrapper, open, shown, opener: opener.value!, sheet, container: wrapper.element.parentElement!, onApply, onDiscard, onClosed, onPick }
}

function part(name: string) {
  return document.querySelector<HTMLElement>(`[data-testid="sheet-${name}"]`)!
}

function body(sheet: HTMLElement) {
  return sheet.querySelector<HTMLElement>('[data-sheet-body]')!
}

function settled() {
  return new Promise(resolve => setTimeout(resolve, 260))
}

const SLIDES_IN = 'cwa:motion-safe:animate-[cwa-sheet-in_var(--cwa-duration-slow)_cubic-bezier(0.32,0.72,0,1)]'
const SLIDES_OUT = 'cwa:motion-safe:animate-[cwa-sheet-out_var(--cwa-duration-slow)_cubic-bezier(0.32,0.72,0,1)]'
const FADES_IN = 'cwa:motion-safe:animate-[cwa-line-in_var(--cwa-duration-slow)_ease-out]'
const FADES_OUT = 'cwa:motion-safe:animate-[cwa-fade-out_var(--cwa-duration-slow)_ease-out]'

function animated() {
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const moving = element.className.includes('animate-[cwa-')
    return moving ? { transitionDelay: '0s', transitionDuration: '0s', animationDelay: '0s', animationDuration: '0.5s' } as CSSStyleDeclaration : real(element, pseudo)
  })
}

function frames() {
  return new Promise(resolve => setTimeout(resolve, 50))
}

function sheetEl() {
  return document.querySelector<HTMLElement>('[data-testid="sheet"]')
}

function scrimEl() {
  return document.querySelector<HTMLElement>('[data-testid="sheet-scrim"]')
}

function ended(element: HTMLElement) {
  element.dispatchEvent(new Event('animationend'))
}

describe('BottomSheet (#461)', () => {
  test('is a modal dialog titled by its label, with a grab handle hidden from screen readers, its header and a scrolling body, and as a menu has no buttons of its own', async () => {
    const { sheet } = await openSheet()

    expect(sheet.getAttribute('role')).toBe('dialog')
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(sheet.getAttribute('aria-labelledby')!)!.textContent!.trim()).toBe('Style')
    expect(part('handle').getAttribute('aria-hidden')).toBe('true')
    expect(sheet.querySelector('#style-sheet')!.contains(sheet.querySelector('ul'))).toBe(true)
    expect(sheet.querySelector('#style-sheet')!.contains(sheet.querySelector('input'))).toBe(true)
    expect([...sheet.querySelectorAll('button')].map(button => button.dataset.testid)).toEqual(['pick'])
  })

  test('a picker has Discard changes (×) at the top left and Apply (✓) at the top right, both at the hit size, either side of the title', async () => {
    const { sheet } = await openSheet({ actions: true })
    const discard = part('discard')
    const apply = part('apply')
    const row = discard.parentElement!

    expect(discard.getAttribute('aria-label')).toBe('Discard changes')
    expect(apply.getAttribute('aria-label')).toBe('Apply')
    expect([...row.children]).toEqual([discard, sheet.querySelector('h2'), apply])
    for (const button of [discard, apply]) {
      expect(button.className).toContain('cwa:size-hit')
      expect(button.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    }
  })

  test.each([
    ['Apply', 'apply', 'onApply'],
    ['Discard changes', 'discard', 'onDiscard'],
  ] as const)('a picker\'s %s says so, then closes and returns focus', async (_, button, said) => {
    const sheet = await openSheet({ actions: true })

    part(button).click()
    await flushPromises()

    expect(sheet[said]).toHaveBeenCalledTimes(1)
    expect(sheet[said === 'onApply' ? 'onDiscard' : 'onApply']).not.toHaveBeenCalled()
    expect(sheet.open.value).toBe(false)
    expect(document.activeElement).toBe(sheet.opener)
  })

  test('sits along the bottom edge at full width, at most 70vh tall, square, above a scrim, and slides up from below the screen as the scrim fades in, only with motion allowed', async () => {
    animated()
    await openSheet()
    const sheet = sheetEl()!
    const scrim = scrimEl()!

    expect(sheet.className).toContain('cwa:inset-x-0')
    expect(sheet.className).toContain('cwa:bottom-0')
    expect(sheet.className).toContain('cwa:max-h-[70vh]')
    expect(sheet.className).not.toMatch(/rounded/)
    expect(scrim.className).toContain('cwa:inset-0')
    await frames()
    expect(sheet.className).toContain(SLIDES_IN)
    expect(scrim.className).toContain(FADES_IN)

    ended(sheet)
    ended(scrim)
    expect(sheet.className).not.toContain(SLIDES_IN)
    expect(scrim.className).not.toContain(FADES_IN)
  })

  test.each([
    ['a choice', async ({ open }: Awaited<ReturnType<typeof openSheet>>) => {
      open.value = false
    }],
    ['Escape', async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }],
    ['a swipe down', async () => {
      drag(part('grip'), 100, [150, 250, 400])
    }],
  ])('closed by %s, it slides down as the scrim fades out, letting no pointer land on either, and goes once its own slide ends, while the page behind is usable again at once', async (_, close) => {
    const opened = await openSheet()
    await frames()
    animated()

    await close(opened)
    await flushPromises()
    await frames()

    const sheet = sheetEl()!
    const scrim = scrimEl()!
    expect(sheet.textContent).toContain('Dark')
    expect(sheet.className).toContain(SLIDES_OUT)
    expect(scrim.className).toContain(FADES_OUT)
    for (const leaving of [sheet, scrim]) {
      expect(leaving.className).toContain('cwa:pointer-events-none')
    }
    expect(opened.container.getAttribute('aria-hidden')).toBeNull()
    expect(document.body.style.pointerEvents).not.toBe('none')
    expect(document.activeElement).toBe(opened.opener)
    expect(opened.onClosed).not.toHaveBeenCalled()

    ended(sheet)
    ended(scrim)
    await flushPromises()
    expect(sheetEl()).toBeNull()
    expect(scrimEl()).toBeNull()
    expect(opened.onClosed).toHaveBeenCalledOnce()
  })

  test('a slide whose end never arrives is still removed once the slide would have ended', async () => {
    const { open, onClosed } = await openSheet()
    await frames()
    animated()

    open.value = false
    await flushPromises()
    await frames()
    expect(sheetEl()).not.toBeNull()
    await new Promise(resolve => setTimeout(resolve, 500))

    expect(sheetEl()).toBeNull()
    expect(scrimEl()).toBeNull()
    expect(onClosed).toHaveBeenCalledOnce()
  })

  test('opened again, it slides up from below the screen once more, wherever a swipe had left it', async () => {
    const { open } = await openSheet()

    drag(part('grip'), 100, [150, 250, 400])
    await flushPromises()
    await frames()
    expect(open.value).toBe(false)
    open.value = true
    await flushPromises()

    expect(sheetEl()!.style.translate).toBe('')
  })

  test('a swipe past the threshold hands over to the slide down at once, from where the finger left it', async () => {
    const { open, onApply } = await openSheet({ actions: true })
    await frames()
    animated()

    drag(part('grip'), 100, [150, 250, 400], { release: false })
    await flushPromises()
    sheetEl()!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientY: 400 }))
    await flushPromises()
    await frames()

    expect(open.value).toBe(false)
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(sheetEl()!.className).toContain(SLIDES_OUT)
    expect(sheetEl()!.style.translate).toBe('0px 300px')
    expect(sheetEl()!.className).not.toContain('cwa:transition-[translate]')
  })

  test('focuses the element its content marks on opening, with the caret after any text already typed', async () => {
    const { sheet } = await openSheet()
    const input = sheet.querySelector('input')!

    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(3)
    expect(input.selectionEnd).toBe(3)
  })

  test('the rest of the page is hidden from assistive technology and takes no pointer while it is open, and is usable again once it closes', async () => {
    const { container, sheet, open } = await openSheet()

    expect(container.contains(sheet)).toBe(false)
    expect(container.getAttribute('aria-hidden')).toBe('true')
    expect(document.body.style.pointerEvents).toBe('none')
    open.value = false
    await flushPromises()
    expect(container.getAttribute('aria-hidden')).toBeNull()
    expect(document.body.style.pointerEvents).not.toBe('none')
  })

  test.each([
    ['Escape', () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
    ['a tap on the scrim', () => document.querySelector<HTMLElement>('[data-testid="sheet-scrim"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))],
  ])('%s closes it, discarding a picker\'s changes, and returns focus to what opened it', async (_, act) => {
    const { open, opener, onApply, onDiscard } = await openSheet({ actions: true })
    await new Promise(resolve => setTimeout(resolve))

    act()
    await flushPromises()

    expect(open.value).toBe(false)
    expect(document.activeElement).toBe(opener)
    expect(onDiscard).toHaveBeenCalledTimes(1)
    await frames()
    expect(sheetEl()).toBeNull()
    expect(onApply).not.toHaveBeenCalled()
  })

  test('unmounting it while open still frees the page and returns focus', async () => {
    const { shown, container, opener } = await openSheet()

    shown.value = false
    await flushPromises()

    expect(container.getAttribute('aria-hidden')).toBeNull()
    expect(document.body.style.pointerEvents).not.toBe('none')
    expect(document.activeElement).toBe(opener)
  })

  test('runs down behind the on-screen keyboard with its content padded clear of it, so iOS 26\'s floating keyboard bar shows the sheet behind it rather than the page, its content never taller than the visible viewport', async () => {
    vi.stubGlobal('innerHeight', 844)
    const viewport = stubVisualViewport({ height: 844 })
    const { sheet, open } = await openSheet()

    expect(sheet.className).toContain('cwa:box-border')
    expect(sheet.className).toContain('cwa:bottom-0')
    expect(sheet.style.bottom).toBe('')
    expect(sheet.style.paddingBottom).toBe('')
    expect(sheet.style.maxHeight).toBe('590.8px')
    expect(sheet.style.height).toBe('')

    viewport.resize({ height: 500, offsetTop: 0 })
    await flushPromises()
    expect(sheet.style.bottom).toBe('')
    expect(sheet.style.paddingBottom).toBe('344px')
    expect(sheet.style.maxHeight).toBe('828px')

    viewport.resize({ height: 844, offsetTop: 0 })
    await flushPromises()
    expect(sheet.style.paddingBottom).toBe('')

    open.value = false
    await flushPromises()
    expect(viewport.listening()).toBe(0)
  })

  test('a search sheet has a fixed 60vh height, so results do not jump as they load, kept within the visible viewport', async () => {
    vi.stubGlobal('innerHeight', 844)
    const viewport = stubVisualViewport({ height: 844 })
    const { sheet } = await openSheet({ search: true })

    expect(sheet.className).toContain('cwa:h-[60vh]')
    expect(sheet.style.height).toBe('506.4px')
    viewport.resize({ height: 400 })
    await flushPromises()
    expect(sheet.style.height).toBe('828px')
    expect(sheet.style.paddingBottom).toBe('444px')
  })

  test.each([
    ['a menu', {}],
    ['a picker', { actions: true }],
  ])('has no axe violations as %s', async (_, props) => {
    await openSheet(props)

    expect(await axeBehindModal(document.body)).toHaveNoViolations()
  })
})

describe('BottomSheet swiped down (#461)', () => {
  test('its handle is drawn in a colour the kit defines, so a phone shows it can be dragged down (#518)', async () => {
    await openSheet()

    expect(shownFill(part('handle'))).toBe('fg-muted')
  })

  test('its handle and title row take the drag from the browser, and the sheet follows the finger down but never up', async () => {
    const { sheet } = await openSheet()

    expect(part('grip').className).toContain('cwa:touch-none')
    expect(part('grip').contains(part('handle'))).toBe(true)
    expect(part('grip').contains(sheet.querySelector('h2'))).toBe(true)
    drag(part('handle'), 100, [130, 160], { release: false })
    await flushPromises()
    expect(sheet.style.translate).toBe('0px 60px')
    expect(sheet.className).not.toContain('cwa:transition-[translate]')
    sheet.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientY: 40 }))
    await flushPromises()
    expect(sheet.style.translate).toBe('0px 0px')
  })

  test.each([
    ['a menu', {}, 'onPick'],
    ['a picker, applying its changes', { actions: true }, 'onApply'],
  ] as const)('released past the threshold, %s closes, returning focus', async (_, props, said) => {
    const opened = await openSheet(props)

    drag(part('grip'), 100, [150, 200, 260])
    await flushPromises()

    expect(opened.open.value).toBe(false)
    expect(document.activeElement).toBe(opened.opener)
    if (said === 'onApply') {
      expect(opened.onApply).toHaveBeenCalledTimes(1)
    }
    expect(opened.onDiscard).not.toHaveBeenCalled()
    expect(opened.onPick).not.toHaveBeenCalled()
  })

  test('released short of the threshold and slowly, it springs back and stays open', async () => {
    const { sheet, open, onApply } = await openSheet({ actions: true })

    drag(part('grip'), 100, [120, 140, 150, 160, 170], { step: 80 })
    await flushPromises()
    await settled()

    expect(sheet.style.translate).toBe('0px 0px')
    expect(sheet.className).toContain('cwa:transition-[translate]')
    expect(open.value).toBe(true)
    expect(onApply).not.toHaveBeenCalled()
  })

  test('a fast downward flick closes it even short of the threshold', async () => {
    const { open, onApply } = await openSheet({ actions: true })

    drag(part('grip'), 100, [115, 140], { step: 10 })
    await settled()
    await flushPromises()

    expect(open.value).toBe(false)
    expect(onApply).toHaveBeenCalledTimes(1)
  })

  test('with reduced motion it closes at once, never sliding', async () => {
    onPhone(true, { reducedMotion: true })
    const { open, sheet } = await openSheet()

    drag(part('grip'), 100, [150, 200, 260])
    expect(sheet.className).not.toContain('cwa:transition-[translate]')
    await flushPromises()

    expect(open.value).toBe(false)
  })

  test('its body drags it only while scrolled to the top, where the browser keeps only scrolling down for itself, and a tap that became a drag picks nothing', async () => {
    const { sheet, open, onPick } = await openSheet()
    const scroller = body(sheet)

    expect(scroller.className).toContain('cwa:touch-pan-down')
    drag(sheet.querySelector('[data-testid="pick"]')!, 100, [150, 200, 260])
    sheet.querySelector<HTMLElement>('[data-testid="pick"]')!.click()
    expect(onPick).not.toHaveBeenCalled()
    await settled()
    await flushPromises()
    expect(open.value).toBe(false)
  })

  test('a tap on its content reaches it even in the same millisecond the content appeared', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const { sheet, onPick } = await openSheet()

    sheet.querySelector<HTMLElement>('[data-testid="pick"]')!.click()
    expect(onPick).toHaveBeenCalledOnce()
  })

  test('a body scrolled down scrolls, never drags, and lets the browser scroll it both ways', async () => {
    const { sheet, open, onPick } = await openSheet()
    const scroller = body(sheet)
    scroller.scrollTop = 40
    scroller.dispatchEvent(new Event('scroll'))
    await flushPromises()

    expect(scroller.className).toContain('cwa:touch-pan-y')
    drag(scroller, 100, [150, 200, 260])
    await settled()
    expect(sheet.style.translate).toBe('')
    expect(open.value).toBe(true)
    sheet.querySelector<HTMLElement>('[data-testid="pick"]')!.click()
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  test('a drag that starts in the search box never moves the sheet', async () => {
    const { sheet, open } = await openSheet()

    drag(sheet.querySelector('input')!, 100, [150, 200, 260])
    await settled()

    expect(sheet.style.translate).toBe('')
    expect(open.value).toBe(true)
  })
})
