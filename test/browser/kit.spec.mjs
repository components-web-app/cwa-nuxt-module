import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { controlRows } from './control-rows.mjs'

const widths = [1280, 390]
const kitBase = process.env.KIT_BASE
const axeSource = createRequire(createRequire(import.meta.url).resolve('vitest-axe')).resolve('axe-core/axe.min.js')

test.skip(!kitBase, 'Set KIT_BASE to a running playground, e.g. KIT_BASE=http://127.0.0.1:3417 pnpm run test:browser kit.spec.mjs')

async function openKit(page, width) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${kitBase}/kit`)
  await page.getByTestId('kit-presence').getByTestId('field-presence-flag').first().waitFor()
  await page.waitForFunction(() => !!document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 120000 })
}

async function settlePopover(page, testId) {
  await page.waitForFunction(id => document.querySelector(`[data-testid="${id}"]`)?.getAnimations().every(animation => animation.playState !== 'running'), testId)
}

function inkGaps(panel) {
  const box = panel.getBoundingClientRect()
  const context = document.createElement('canvas').getContext('2d')
  const caret = [...panel.children].filter(child => getComputedStyle(child).position === 'absolute')
  const ignored = element => element.closest('svg, .cwa\\:sr-only') || caret.some(part => part.contains(element))
  const filled = element => element !== panel && !['rgba(0, 0, 0, 0)', 'transparent'].includes(getComputedStyle(element).backgroundColor)
  const boxes = [...panel.querySelectorAll('*')].filter(element => !ignored(element) && filled(element) && element.getClientRects().length)
  const ink = boxes.filter(element => !boxes.some(other => other !== element && other.contains(element))).map(element => element.getBoundingClientRect())
  let wraps = false
  const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement
    if (!node.textContent.trim() || ignored(element) || boxes.some(filledBox => filledBox.contains(element))) {
      continue
    }
    const style = getComputedStyle(element)
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const metrics = context.measureText('H')
    const range = document.createRange()
    range.selectNodeContents(node)
    const lines = [...range.getClientRects()].filter(rect => rect.width)
    wraps ||= new Set(lines.map(rect => Math.round(rect.top))).size > 1
    for (const line of lines) {
      const baseline = line.top + metrics.fontBoundingBoxAscent
      ink.push({ top: baseline - metrics.actualBoundingBoxAscent, bottom: baseline, left: line.left, right: line.right })
    }
  }
  return {
    top: Math.min(...ink.map(rect => rect.top)) - box.top,
    right: box.right - Math.max(...ink.map(rect => rect.right)),
    bottom: box.bottom - Math.max(...ink.map(rect => rect.bottom)),
    left: Math.min(...ink.map(rect => rect.left)) - box.left,
    wraps,
  }
}

const tooltipSurfaces = [
  ['an information popover, with its title and Close', 'field-info-popover', page => page.locator('main').getByTestId('field-info').first().click()],
  ['a disabled button\'s reason', 'button-reason', page => page.locator('main button[title="Nothing has changed since the last save"]').first().click({ force: true })],
  ['a field\'s error popover, ending in its buttons', 'field-status-popover', page => page.getByTestId('kit-input-error').locator('input').focus()],
  ['a field\'s conflict popover', 'field-status-popover', page => page.getByTestId('kit-input-conflict').locator('input').focus()],
]

for (const width of widths) {
  test(`kit at ${width}: a peer's flag and ring sit clear of every field's label in a manager row`, async ({ page }) => {
    await openKit(page, width)
    const bar = page.getByTestId('kit-presence')
    const fields = await bar.locator('[data-cwa-field], [data-testid="field-presence"]').count()
    expect(fields).toBeGreaterThan(0)

    const clashes = await bar.evaluate((root) => {
      const rect = element => element.getBoundingClientRect()
      const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      const labels = [...root.querySelectorAll('label')].filter(label => label.getClientRects().length && !label.closest('.cwa\\:sr-only') && !label.classList.contains('cwa:sr-only'))
      const flags = [...document.querySelectorAll('[data-testid="field-presence-flag"]')]
      const rings = [...root.querySelectorAll('[data-testid="field-presence"]')]
      return {
        labels: labels.length,
        flags: flags.length,
        rings: rings.length,
        clashes: [...flags, ...rings].flatMap(mark => labels.filter(label => overlaps(rect(mark), rect(label))).map(label => `${mark.dataset.testid} over "${label.textContent.trim()}"`)),
      }
    })
    expect(clashes.flags).toBe(5)
    expect(clashes.rings).toBe(5)
    expect(clashes.labels).toBe(5)
    expect(clashes.clashes).toEqual([])
  })

  test(`kit at ${width}: the page never scrolls sideways, with every simulation's fields in a manager row`, async ({ page }) => {
    await openKit(page, width)
    const rows = page.locator('button', { hasText: /^Manager row$/ })
    for (let index = 0; index < await rows.count(); index++) {
      await rows.nth(index).scrollIntoViewIfNeeded()
      await expect(async () => {
        await rows.nth(index).click()
        await expect(rows.nth(index)).toHaveAttribute('data-state', 'on', { timeout: 500 })
      }).toPass()
    }
    await expect(page.locator('.kit-place-bar [data-testid="manager-tab"]')).toHaveCount(await rows.count())
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })

  test(`kit at ${width}: a list row opens from anywhere but its action, and a table ${width < 480 ? 'stacks its cells' : 'keeps its columns'} without scrolling sideways`, async ({ page }) => {
    await openKit(page, width)
    const list = page.getByTestId('kit-item-list')
    const opened = page.getByTestId('kit-item-opened')
    const row = list.getByTestId('item-list-row').nth(1)
    await row.getByRole('button', { name: /^Download the slides/ }).click()
    await expect(opened).toHaveText('none')
    const box = await row.boundingBox()
    await page.mouse.click(box.x + box.width - 6, box.y + 6)
    await expect(opened).toHaveText('habits')

    const table = page.getByTestId('kit-data-table')
    const fit = await table.getByTestId('data-table').evaluate(element => element.scrollWidth - element.clientWidth)
    expect(fit).toBeLessThanOrEqual(0)
    const cells = await table.getByTestId('data-table-row').first().locator('td').evaluateAll(all => new Set(all.map(cell => Math.round(cell.getBoundingClientRect().top))).size)
    expect(cells).toBe(width < 480 ? 4 : 1)
    expect(await table.getByRole('columnheader').count()).toBe(4)
  })

  test(`kit at ${width}: a table with grouped headers, row headers and a total ${width < 480 ? 'stacks with the total last' : 'keeps its columns'}, never scrolls sideways and has no axe violations`, async ({ page }) => {
    await openKit(page, width)
    const table = page.getByTestId('kit-data-table-sales')
    expect(await table.getByTestId('data-table').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const cells = await table.getByTestId('data-table-row').first().locator('th, td').evaluateAll(all => new Set(all.map(cell => Math.round(cell.getBoundingClientRect().top))).size)
    expect(cells).toBe(width < 480 ? 5 : 1)
    const lastRow = await table.getByTestId('data-table-row').last().boundingBox()
    const total = await table.getByTestId('data-table-summary').boundingBox()
    expect(total.y).toBeGreaterThanOrEqual(lastRow.y + lastRow.height)
    expect(await table.locator('tfoot').evaluate(element => getComputedStyle(element).borderTopWidth)).toBe('2px')
    expect(await table.getByRole('rowheader').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining('January'), expect.stringContaining('Total')]))
    expect(await table.getByRole('columnheader').count()).toBe(7)
    await page.addScriptTag({ path: axeSource })
    const violations = await page.evaluate(async () => {
      const result = await window.axe.run('[data-testid="kit-data-table-sales"]', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, rules: { region: { enabled: false } } })
      return result.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`)
    })
    expect(violations).toEqual([])
  })

  test(`kit at ${width}: a row of stat tiles wraps in the app's grid without scrolling sideways, a loading tile's content is as tall as a loaded one's, and only linked tiles take focus, with their ring`, async ({ page }) => {
    await openKit(page, width)
    const stats = page.getByTestId('kit-stats')
    await stats.scrollIntoViewIfNeeded()
    const layout = await stats.evaluate((list) => {
      const tiles = [...list.children].map(item => item.firstElementChild.getBoundingClientRect())
      return { rows: new Set(tiles.map(tile => Math.round(tile.top))).size, widest: Math.max(...tiles.map(tile => tile.right)) }
    })
    expect(layout.rows).toBeGreaterThanOrEqual(width < 480 ? 4 : 1)
    expect(layout.widest).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await expect(stats.getByRole('link')).toHaveCount(2)
    const link = stats.getByRole('link', { name: 'Pending orders' })
    const contentHeight = locator => locator.locator('dl').evaluate(element => element.getBoundingClientRect().height)
    const [loaded, loading] = await Promise.all([contentHeight(link), contentHeight(stats.locator('[aria-busy="true"]', { hasText: 'Subscribers' }))])
    expect(Math.abs(loaded - loading)).toBeLessThanOrEqual(1)
    await link.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    expect(await link.evaluate(element => [getComputedStyle(element).outlineStyle, getComputedStyle(element).outlineWidth])).toEqual(['solid', '2px'])
  })

  test(`kit at ${width}: an information popover stands 4 to 6px from its ⓘ glyph, not from the button's hit area (#461)`, async ({ page }) => {
    await openKit(page, width)
    await page.waitForLoadState('networkidle')
    const trigger = page.locator('main').getByTestId('field-info').first()
    await trigger.click()
    await page.getByTestId('field-info-popover').waitFor()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await settlePopover(page, 'field-info-popover')

    const gap = await trigger.evaluate((button) => {
      const glyph = button.querySelector('svg').getBoundingClientRect()
      const panel = document.querySelector('[data-testid="field-info-popover"]')
      const box = panel.getBoundingClientRect()
      const caret = [...panel.querySelectorAll('svg')].at(-1).getBoundingClientRect()
      return Math.max(glyph.top - Math.max(box.bottom, caret.bottom), Math.min(box.top, caret.top) - glyph.bottom)
    })
    expect(gap).toBeGreaterThanOrEqual(4)
    expect(gap).toBeLessThanOrEqual(6)
  })

  test(`kit at ${width}: the ⓘ shows its popover open by its glyph turning the accent blue, with no fill behind it and no line under it, and hovering it changes only the glyph's colour (#461)`, async ({ page }) => {
    await openKit(page, width)
    await page.waitForLoadState('networkidle')
    const trigger = page.locator('main').getByTestId('field-info').first()
    const look = () => trigger.evaluate((button) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--cwa-color-accent-fg)'
      button.after(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      const style = getComputedStyle(button)
      return { glyph: getComputedStyle(button.querySelector('svg')).color, accent, fill: style.backgroundColor, shadow: style.boxShadow, open: button.getAttribute('aria-expanded') }
    })
    const rest = await look()
    expect(rest.open).toBe('false')
    expect(rest.glyph).not.toBe(rest.accent)
    expect(rest.fill).toBe('rgba(0, 0, 0, 0)')

    await trigger.hover()
    const hovered = await look()
    expect(hovered.fill).toBe('rgba(0, 0, 0, 0)')
    expect(hovered.glyph).not.toBe(rest.glyph)

    await trigger.click()
    await page.getByTestId('field-info-popover').waitFor()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const open = await look()
    expect(open.glyph).toBe(open.accent)
    expect(open.fill).toBe('rgba(0, 0, 0, 0)')
    expect(open.shadow).toBe('none')
  })

  for (const [name, testId, open] of tooltipSurfaces) {
    test(`kit at ${width}: ${name} shows as much space above its text as below it and at its sides, measured to the letters, not to the boxes (#461)`, async ({ page }) => {
      await openKit(page, width)
      await page.waitForLoadState('networkidle')
      await open(page)
      await page.getByTestId(testId).waitFor()
      await settlePopover(page, testId)

      const gaps = await page.getByTestId(testId).evaluate(inkGaps)
      expect(Math.abs(gaps.top - gaps.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(gaps.bottom - gaps.left)).toBeLessThanOrEqual(1)
      if (gaps.wraps) {
        expect(gaps.right).toBeGreaterThanOrEqual(gaps.left - 1)
      }
      else {
        expect(Math.abs(gaps.right - gaps.left)).toBeLessThanOrEqual(1)
      }
    })
  }

  test(`kit at ${width}: stacked demo rows never touch`, async ({ page }) => {
    await openKit(page, width)
    const touching = await page.locator('main').evaluate((main) => {
      const demo = element => !element.matches('h1, h2, h3, p, table, [hidden]') && element.getClientRects().length > 0
      const blocks = [...main.querySelectorAll('section *')].filter(element => demo(element) && element.parentElement && (element.parentElement.tagName === 'SECTION' || element.parentElement.classList.contains('kit-stack')))
      return blocks.flatMap((block) => {
        const next = block.nextElementSibling
        if (!next || !blocks.includes(next)) {
          return []
        }
        const space = next.getBoundingClientRect().top - block.getBoundingClientRect().bottom
        return space < 12 ? [`${block.className || block.tagName} then ${next.className || next.tagName}: ${Math.round(space)}px`] : []
      })
    })
    expect(touching).toEqual([])
  })
}

const floatingSurfaces = [
  ['the resource stack at the pointer', false, async (page) => {
    const area = page.getByTestId('kit-stack-area')
    await area.scrollIntoViewIfNeeded()
    const box = await area.boundingBox()
    await page.mouse.click(box.x + 40, box.y + 20, { button: 'right' })
  }],
  ['the resource stack over its button', false, page => page.getByRole('button', { name: 'Rich text' }).click()],
  ['the split button menu', true, page => page.getByTestId('kit-split').getByRole('button').last().click()],
  ['an information popover', true, page => page.locator('main').getByTestId('field-info').first().click()],
  ['a disabled button\'s reason', true, page => page.locator('main button[title="Nothing has changed since the last save"]').first().click({ force: true })],
  ['a field\'s error popover', true, page => page.getByTestId('kit-input-error').locator('input').focus()],
  ['a select menu', true, page => page.locator('main').getByTestId('select-trigger').first().click()],
  ['a multi-select menu', true, page => page.locator('main').getByTestId('multi-input').first().click()],
  ['a resource search menu', true, async (page) => {
    const input = page.locator('main').getByTestId('search-input').first()
    await input.click()
    await input.fill('a')
  }],
  ['a date picker\'s calendar', true, page => page.locator('main [data-date-picker-trigger]:not([disabled])').first().click()],
  ['a day range picker\'s calendar', true, page => page.locator('main').getByTestId('day-range-trigger').first().click()],
  ['an image\'s alt text popover', true, page => page.locator('main').getByTestId('image-alt-chip').first().click()],
  ['the link popover', true, page => page.locator('main').getByRole('button', { name: 'Link', exact: true }).click()],
]

function sampleFloating() {
  window.cwaFloatingFrames = []
  const sample = () => {
    const wrappers = [...document.querySelectorAll('[data-reka-popper-content-wrapper]')]
    if (!wrappers.length && !window.cwaFloatingFrames.length) {
      requestAnimationFrame(sample)
      return
    }
    window.cwaFloatingFrames.push(wrappers.map((wrapper) => {
      const content = wrapper.firstElementChild
      const style = getComputedStyle(wrapper)
      const contentStyle = content ? getComputedStyle(content) : style
      const placement = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform)
      const rect = wrapper.getBoundingClientRect()
      return {
        id: content?.getAttribute('data-testid') ?? content?.getAttribute('role'),
        x: placement.e,
        y: placement.f,
        painted: style.visibility !== 'hidden' && contentStyle.visibility !== 'hidden' && Number(contentStyle.opacity) > 0 && rect.width > 0,
        rising: !!content?.getAnimations().some(animation => animation.animationName === 'cwa-rise' && animation.playState === 'running'),
        rest: { opacity: contentStyle.opacity, scale: contentStyle.scale, translate: contentStyle.translate },
      }
    }))
    if (window.cwaFloatingFrames.length < 45) {
      requestAnimationFrame(sample)
    }
  }
  requestAnimationFrame(sample)
}

for (const [name, rises, open] of floatingSurfaces) {
  test(`kit: ${name} is never painted before it is placed${rises ? ', rises into place and ends at rest' : ''} (#461)`, async ({ page }) => {
    await openKit(page, 1280)
    await page.waitForLoadState('networkidle')
    await page.evaluate(sampleFloating)
    await open(page)
    await page.waitForFunction(() => window.cwaFloatingFrames.length >= 45)

    const frames = await page.evaluate(() => window.cwaFloatingFrames)
    const final = frames.at(-1)
    expect(final.filter(surface => surface.painted).length).toBeGreaterThan(0)
    const misplaced = frames.flatMap((frame, index) => frame.filter((surface) => {
      const placed = final.find(last => last.id === surface.id)
      return surface.painted && placed && (Math.abs(placed.x - surface.x) > 1 || Math.abs(placed.y - surface.y) > 1)
    }).map(surface => `frame ${index}: ${surface.id} at ${surface.x},${surface.y}`))
    expect(misplaced).toEqual([])
    if (rises) {
      expect(frames.some(frame => frame.some(surface => surface.rising))).toBe(true)
      expect(final.filter(surface => surface.painted).map(surface => surface.rest)).toEqual(final.filter(surface => surface.painted).map(() => ({ opacity: '1', scale: 'none', translate: 'none' })))
    }
  })
}

const kitDialogs = [
  ['a centred dialog', 'dialog', 'dialog-overlay', page => page.getByTestId('kit-dialog-open').click()],
  ['a confirm', 'confirm', 'confirm-scrim', page => page.getByTestId('kit-confirm-simple').click()],
]

for (const [name, testId, overlayId, open] of kitDialogs) {
  test(`kit: ${name} rises 0.5rem into its centred place over an overlay that fades in, and ends at rest (#461)`, async ({ page }) => {
    await openKit(page, 1280)
    await page.waitForLoadState('networkidle')
    await page.evaluate(([testId, overlayId]) => {
      window.cwaDialogFrames = []
      const sample = () => {
        const panel = document.querySelector(`[data-testid="${testId}"]`)
        const overlay = document.querySelector(`[data-testid="${overlayId}"]`)
        if (panel) {
          const rect = panel.getBoundingClientRect()
          const style = getComputedStyle(panel)
          window.cwaDialogFrames.push({
            centre: { x: rect.left + rect.width / 2 - innerWidth / 2, y: rect.top + rect.height / 2 - innerHeight / 2 },
            opacity: Number(style.opacity),
            scale: style.scale,
            rising: panel.getAnimations().some(animation => animation.animationName === 'cwa-rise' && animation.playState === 'running'),
            fading: !!overlay?.getAnimations().some(animation => animation.animationName === 'cwa-line-in' && animation.playState === 'running'),
          })
        }
        if (window.cwaDialogFrames.length < 40) {
          requestAnimationFrame(sample)
        }
      }
      requestAnimationFrame(sample)
    }, [testId, overlayId])
    await open(page)
    await page.waitForFunction(() => window.cwaDialogFrames.length >= 40)

    const frames = await page.evaluate(() => window.cwaDialogFrames)
    const final = frames.at(-1)
    expect(frames.some(frame => frame.rising)).toBe(true)
    expect(frames.some(frame => frame.fading)).toBe(true)
    expect(frames.some(frame => frame.centre.y > 1)).toBe(true)
    expect(frames.every(frame => frame.centre.y <= 8.5 && frame.centre.y >= -0.5)).toBe(true)
    expect(final.rising).toBe(false)
    expect({ opacity: final.opacity, scale: final.scale }).toEqual({ opacity: 1, scale: 'none' })
    expect(Math.abs(final.centre.x)).toBeLessThan(1)
    expect(Math.abs(final.centre.y)).toBeLessThan(1)
  })
}

test('kit: under reduced motion nothing rises or fades in as a popover, menu, dialog or confirm opens (#461)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openKit(page, 1280)
  const moving = () => page.evaluate(() => document.getAnimations().map(animation => animation.animationName).filter(name => name === 'cwa-rise' || name === 'cwa-line-in'))

  await page.locator('main').getByTestId('field-info').first().click()
  await page.getByTestId('field-info-popover').waitFor()
  expect(await moving()).toEqual([])
  await page.keyboard.press('Escape')
  await page.locator('main').getByTestId('select-trigger').first().click()
  await page.getByRole('listbox').first().waitFor()
  expect(await moving()).toEqual([])
  await page.keyboard.press('Escape')
  await page.getByTestId('kit-confirm-simple').click()
  await page.getByTestId('confirm').waitFor()
  expect(await moving()).toEqual([])
  await page.keyboard.press('Escape')
  await page.getByTestId('kit-dialog-open').click()
  await page.getByTestId('dialog').waitFor()
  expect(await moving()).toEqual([])
})

for (const width of widths) {
  test(`kit at ${width}: a segmented control in a dialog is only as wide as its options (#461)`, async ({ page }) => {
    await openKit(page, width)
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'Dialog', exact: true }).first().click()
    const group = page.getByRole('group', { name: 'Align', exact: true }).first()
    await group.waitFor()

    const sizes = await group.evaluate((element) => {
      const field = element.closest('[data-cwa-field]') ?? element.parentElement.parentElement
      return {
        group: element.getBoundingClientRect().width,
        options: [...element.querySelectorAll('button')].reduce((sum, option) => sum + option.getBoundingClientRect().width, 0),
        column: field.getBoundingClientRect().width,
      }
    })
    expect(Math.abs(sizes.group - sizes.options)).toBeLessThanOrEqual(1)
    expect(sizes.group).toBeLessThan(sizes.column)
  })
}

for (const [width, height] of [[1280, 600], [390, 600]]) {
  test(`kit at ${width}×${height}: a choice in a slide-over reveals content below the fold, and it scrolls fully into view (#461)`, async ({ page }) => {
    await openKit(page, width)
    await page.setViewportSize({ width, height })
    const nesting = page.getByTestId('kit-reveal-nesting').getByRole('group')
    await expect(async () => {
      await page.getByTestId('kit-reveal-open').click()
      await nesting.waitFor({ state: 'attached', timeout: 1000 })
    }).toPass()
    const scroller = nesting.locator('xpath=ancestor::*[@data-cwa-scroll][1]')

    const placeControlAt = edge => nesting.evaluate((group, edge) => {
      const body = group.closest('[data-cwa-scroll]')
      const view = body.getBoundingClientRect()
      const control = group.getBoundingClientRect()
      const low = view.top + body.clientHeight
      body.scrollTop += edge === 'bottom' ? control.bottom - low : control.top - view.top - 8
      const placed = group.getBoundingClientRect()
      return edge === 'bottom' ? Math.abs(placed.bottom - low) < 2 : Math.abs(placed.top - view.top - 8) < 2
    }, edge)
    const choose = async (label) => {
      const option = nesting.getByRole('button', { name: label, exact: true })
      await expect(async () => {
        await option.focus()
        await page.keyboard.press('Enter')
        await expect(option).toHaveAttribute('aria-pressed', 'true', { timeout: 500 })
      }).toPass()
      return option
    }
    const inView = testId => page.getByTestId(testId).evaluate((element) => {
      const body = element.closest('[data-cwa-scroll]')
      const view = body.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      return box.top >= view.top - 1 && box.bottom <= view.top + body.clientHeight + 1
    })

    expect(await placeControlAt('bottom')).toBe(true)
    expect(await inView('kit-reveal-nesting')).toBe(true)
    const option = await choose('Page data')
    await expect.poll(() => inView('kit-reveal-parent-data')).toBe(true)
    await expect(option).toBeFocused()

    await choose('Nothing')
    expect(await placeControlAt('top')).toBe(true)
    const before = await scroller.evaluate(body => body.scrollTop)
    await choose('Page data')
    await expect.poll(() => inView('kit-reveal-parent-data')).toBe(true)
    const after = await scroller.evaluate(body => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(body.scrollTop)))))
    expect(after).toBe(before)
  })
}

const stackOpenings = [
  ['at the pointer', floatingSurfaces[0][2]],
  ['over its button, as the header\'s path selector opens it', floatingSurfaces[1][2]],
]

for (const [name, open] of stackOpenings) {
  test(`kit: the resource stack opened ${name} never moves sideways while it appears (#461)`, async ({ page }) => {
    await openKit(page, 1280)
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => {
      window.cwaStackFrames = []
      const sample = () => {
        const panel = document.querySelector('[data-testid="resource-stack"]')?.firstElementChild
        if (!panel && !window.cwaStackFrames.length) {
          requestAnimationFrame(sample)
          return
        }
        const rect = panel.getBoundingClientRect()
        const style = getComputedStyle(panel.parentElement)
        window.cwaStackFrames.push({ x: rect.left, y: rect.top, painted: style.visibility !== 'hidden' && Number(getComputedStyle(panel).opacity) > 0 })
        if (window.cwaStackFrames.length < 30) {
          requestAnimationFrame(sample)
        }
      }
      requestAnimationFrame(sample)
    })
    await open(page)
    await page.waitForFunction(() => window.cwaStackFrames.length >= 30)

    const frames = await page.evaluate(() => window.cwaStackFrames)
    const final = frames.at(-1)
    const painted = frames.filter(frame => frame.painted)
    expect(painted.length).toBeGreaterThan(0)
    expect(painted.filter(frame => Math.abs(frame.x - final.x) > 1)).toEqual([])
    expect(painted.filter(frame => frame.y > final.y + 1 || frame.y < final.y - 5)).toEqual([])
  })
}

for (const [selected, where, option] of [['0', 'innermost', 'Innermost'], ['4', 'outermost shown', 'Outermost shown'], ['1', 'second', 'Second']]) {
  test(`kit: with the ${where} level selected, the resource stack opens with the innermost name exactly over its button's, every name is centred in its level's box, and a selected name sits and measures as an unselected one with the same text (#461)`, async ({ page }) => {
    await openKit(page, 1280)
    await page.waitForLoadState('networkidle')
    const control = page.getByTestId('kit-stack-selected')
    await control.scrollIntoViewIfNeeded()
    await control.getByText(option, { exact: true }).click()
    const opener = page.getByTestId('kit-stack-open')
    await opener.click()
    const stack = page.getByTestId('resource-stack')
    await expect(stack.locator('[aria-selected="true"]')).toHaveCount(1)
    await expect.poll(() => stack.evaluate(panel => getComputedStyle(panel.firstElementChild.parentElement).visibility)).toBe('visible')
    await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished)))
    const measured = await page.evaluate(({ selected }) => {
      const label = (level) => {
        const box = level.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(level.querySelector(':scope > [data-stack-name] [data-stack-label]'))
        const text = range.getBoundingClientRect()
        return { offset: (text.left + text.width / 2) - (box.left + box.width / 2), width: text.width, weight: getComputedStyle(level.querySelector(':scope > [data-stack-name]')).fontWeight }
      }
      const levels = [...document.querySelectorAll('[data-testid="resource-stack"] [role="treeitem"]')]
      const text = (element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return range.getBoundingClientRect()
      }
      const opener = text(document.querySelector('[data-testid="kit-stack-open"] span:not([aria-hidden])'))
      const inner = text(document.querySelector('[data-stack-innermost] > [data-stack-name] [data-stack-label]'))
      const centred = levels.map((level) => {
        const box = level.getBoundingClientRect()
        const name = text(level.querySelector(':scope > [data-stack-name] [data-stack-label]'))
        return { label: level.getAttribute('aria-label'), off: (name.left + name.width / 2) - (box.left + box.width / 2) }
      })
      const chosen = levels.find(level => level.getAttribute('aria-selected') === 'true')
      const twin = levels.find(level => level !== chosen && level.getAttribute('aria-label') === chosen.getAttribute('aria-label'))
      return {
        over: { left: inner.left - opener.left, top: inner.top - opener.top },
        chosen: label(chosen),
        twin: twin ? label(twin) : undefined,
        centred,
        selected,
      }
    }, { selected })
    expect(measured.centred.length).toBeGreaterThanOrEqual(3)
    expect(measured.centred.filter(level => Math.abs(level.off) > 1)).toEqual([])
    expect(Math.abs(measured.over.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(measured.over.top)).toBeLessThanOrEqual(1)
    if (measured.twin) {
      expect(Math.abs(measured.chosen.offset - measured.twin.offset)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(measured.chosen.width - measured.twin.width)).toBeLessThanOrEqual(0.5)
      expect(measured.chosen.weight).toBe(measured.twin.weight)
    }
    if (selected === '1') {
      expect(measured.twin).toBeDefined()
      await page.screenshot({ path: process.env.KIT_SCREENSHOT ?? 'test-results/kit-stack-selected.png', clip: await stack.locator('[role="tree"]').boundingBox() ?? undefined })
    }
  })
}

for (const width of widths) {
  for (const touch of [false, true]) {
    test(`kit at ${width}${touch ? ' with touch sizes' : ''}: an image field's buttons, thumbnail and Alt button share one height and one centre, in the bar and in a dialog (#461)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`${kitBase}/kit`)
      await page.waitForLoadState('networkidle')
      if (touch) {
        await page.getByTestId('kit-toolbar-touch').getByRole('switch').click()
      }
      const measure = scope => scope.evaluate((root) => {
        const box = (element) => {
          const rect = element.getBoundingClientRect()
          return { height: rect.height, centre: rect.top + rect.height / 2 }
        }
        const parts = field => [
          field.querySelector('[data-testid="file-choose"]'),
          field.querySelector('[data-testid="file-remove"]'),
          field.querySelector('img, span[aria-hidden="true"]'),
        ].filter(Boolean)
        const chips = [...root.querySelectorAll('[data-testid="image-alt-chip"]')]
        return [
          ...[...root.querySelectorAll('[data-testid="file-upload"]')].map(field => parts(field).map(box)),
          ...chips.map(chip => [chip, ...parts(chip.parentElement.querySelector('[data-testid="file-upload"]'))].map(box)),
        ]
      })
      const expectAligned = (groups) => {
        expect(groups.length).toBeGreaterThan(0)
        for (const parts of groups) {
          expect(parts.length).toBeGreaterThanOrEqual(3)
          for (const part of parts) {
            expect(Math.abs(part.height - parts[0].height)).toBeLessThanOrEqual(1)
            expect(Math.abs(part.centre - parts[0].centre)).toBeLessThanOrEqual(1)
          }
        }
      }

      const bar = page.getByTestId('kit-image-alt-bar')
      await bar.scrollIntoViewIfNeeded()
      expectAligned(await measure(bar))
      expect(await bar.getByTestId('image-alt-chip').count()).toBe(1)

      await page.getByTestId('kit-image-alt-dialog-open').click()
      const dialog = page.getByTestId('dialog')
      await dialog.getByTestId('image-alt-chip').waitFor()
      expectAligned(await measure(dialog))
    })
  }
}

test('kit: only one field status popover shows at a time, and Close or Escape keeps it closed while the pointer and focus stay (#461)', async ({ page }) => {
  await page.clock.install()
  await openKit(page, 1280)
  const popovers = page.getByTestId('field-status-popover')
  const error = page.getByTestId('kit-input-error').locator('input')
  const conflict = page.getByTestId('kit-input-conflict').locator('input')
  const labels = () => popovers.evaluateAll(each => each.map(popover => popover.getAttribute('aria-label')))
  const HOVER_DELAY_PASSED = 700

  await error.scrollIntoViewIfNeeded()
  await error.hover()
  await expect(popovers).toHaveAttribute('aria-label', 'error: not saved')
  await conflict.hover()
  await expect(popovers).toHaveAttribute('aria-label', 'conflict: changed by Alex')
  expect(await labels()).toEqual(['conflict: changed by Alex'])

  await conflict.click()
  await error.hover()
  await expect(popovers).toHaveAttribute('aria-label', 'error: not saved')
  expect(await labels()).toEqual(['error: not saved'])
  await page.mouse.move(2, 450)
  await expect(popovers).toHaveAttribute('aria-label', 'conflict: changed by Alex')

  await popovers.getByRole('button', { name: 'Close' }).click()
  await expect(popovers).toHaveCount(0)
  await expect(conflict).toBeFocused()
  await conflict.hover()
  await page.clock.runFor(HOVER_DELAY_PASSED)
  await expect(popovers).toHaveCount(0)

  await page.mouse.move(2, 450)
  await error.click()
  await expect(popovers).toHaveAttribute('aria-label', 'error: not saved')
  await page.keyboard.press('Escape')
  await expect(popovers).toHaveCount(0)
  await page.clock.runFor(HOVER_DELAY_PASSED)
  await expect(popovers).toHaveCount(0)
  await expect(error).toBeFocused()

  await page.mouse.move(2, 450)
  await page.locator('body').evaluate(() => document.activeElement?.blur())
  await conflict.hover()
  await expect(popovers).toHaveAttribute('aria-label', 'conflict: changed by Alex')
  await popovers.getByRole('button', { name: 'Close' }).click()
  await expect(popovers).toHaveCount(0)
  await page.clock.runFor(HOVER_DELAY_PASSED)
  await expect(popovers).toHaveCount(0)
  await expect(page.locator('body')).toBeFocused()
  await conflict.hover()
  await expect(popovers).toHaveAttribute('aria-label', 'conflict: changed by Alex')
})

test('kit: a field\'s focus ring fades in from transparent, never from white (#461)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${kitBase}/kit`)
  await page.waitForLoadState('networkidle')

  const frames = await page.evaluate(async () => {
    const ringed = [...document.querySelectorAll('main input:not([type="file"]):not([type="checkbox"])')]
      .map(input => [input, input.closest('[class*="focus-within:outline-accent-fg"]')])
      .filter(([input, ring]) => ring && input.getClientRects().length && !input.disabled)
      .slice(0, 8)
    const samples = []
    for (const [input, ring] of ringed) {
      input.scrollIntoView({ block: 'center' })
      await new Promise(resolve => requestAnimationFrame(resolve))
      input.focus()
      for (let frame = 0; frame < 12; frame++) {
        const style = getComputedStyle(ring)
        samples.push({ field: input.name || input.getAttribute('aria-label') || input.id, colour: style.outlineColor, style: style.outlineStyle })
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
      input.blur()
    }
    return samples
  })

  const white = frames.filter(({ colour, style }) => {
    const [r, g, b, a = 1] = colour.match(/[\d.]+/g).map(Number)
    return style !== 'none' && a > 0.05 && r > 180 && g > 180 && b > 180
  })
  expect(new Set(frames.map(({ field }) => field)).size).toBeGreaterThanOrEqual(4)
  expect(frames.some(({ colour }) => colour === 'rgb(96, 165, 250)')).toBe(true)
  expect(white).toEqual([])
})

test('kit: a textarea beside its label lines the label up with its first line of text, and no manager row holds one (#461)', async ({ page }) => {
  const warnings = []
  page.on('console', message => message.text().includes('CwaUiTextarea') && warnings.push(message.text()))
  await openKit(page, 1280)
  const textarea = page.locator('[data-kit-field="textarea"]').first()
  await textarea.scrollIntoViewIfNeeded()
  const offset = await textarea.evaluate((field) => {
    const element = field.querySelector('textarea')
    const label = document.querySelector(`label[for="${element.id}"]`)
    const firstLine = (box) => {
      const style = getComputedStyle(box)
      const top = box.getBoundingClientRect().top + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.borderTopWidth)
      return top + Number.parseFloat(style.lineHeight) / 2
    }
    return firstLine(label) - firstLine(element)
  })
  expect(Math.abs(offset)).toBeLessThanOrEqual(1)

  const rows = page.locator('button', { hasText: /^Manager row$/ })
  for (let index = 0; index < await rows.count(); index++) {
    await rows.nth(index).scrollIntoViewIfNeeded()
    await expect(async () => {
      await rows.nth(index).click()
      await expect(rows.nth(index)).toHaveAttribute('data-state', 'on', { timeout: 500 })
    }).toPass()
  }
  await expect(page.locator('.kit-place-bar [data-testid="manager-tab"]')).toHaveCount(await rows.count())
  await expect(page.locator('.kit-place-bar [data-kit-field]').first()).toBeAttached()
  await expect(page.locator('.kit-place-bar [data-kit-field="textarea"]')).toHaveCount(0)
  expect(warnings).toEqual([])
})

for (const [width, height] of [[1280, 600], [390, 600]]) {
  test(`kit at ${width}×${height}: six toasts show the oldest 3 and "+3 more", which expands them all in a stack that scrolls within the window, and Dismiss all clears them`, async ({ page }) => {
    await openKit(page, width)
    await page.setViewportSize({ width, height })
    const toaster = page.getByTestId('toaster')
    const more = toaster.getByRole('button', { name: 'Show 3 more notifications' })
    await expect(async () => {
      await page.getByTestId('kit-toast-six').click()
      await page.getByTestId('kit-toast-six').blur()
      await expect(more).toBeVisible({ timeout: 500 })
    }).toPass()
    await expect(toaster.getByTestId('toast-title')).toHaveText(['Title wasn’t saved', 'Oops! There was a problem.', 'Mercure reconnected'])

    await more.click()
    await expect(toaster.getByTestId('toast-title')).toHaveCount(6)
    const list = toaster.getByTestId('toaster-list')
    const boxes = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect()
      const list = document.querySelector('[data-testid="toaster-list"]')
      return { list: rect('[data-testid="toaster-list"]'), row: rect('[data-testid="toaster-overflow"]'), scrolls: list.scrollHeight > list.clientHeight, page: document.documentElement.scrollWidth }
    })
    expect(boxes.list.top).toBeGreaterThanOrEqual(0)
    expect(boxes.row.bottom).toBeLessThanOrEqual(height)
    expect(boxes.scrolls).toBe(true)
    expect(boxes.page).toBeLessThanOrEqual(width)
    await list.evaluate(element => element.scrollTo({ top: element.scrollHeight }))
    await expect(toaster.getByTestId('toast-title').last()).toBeInViewport()

    await page.keyboard.press('Escape')
    await expect(toaster.getByTestId('toast-title')).toHaveCount(3)
    await toaster.getByRole('button', { name: 'Dismiss all 6 notifications' }).click()
    await expect(toaster.getByTestId('toast-title')).toHaveCount(0)
  })
}

for (const width of [1280]) {
  test(`kit at ${width}: a multi-select keeps its width and height when it opens and closes, and shows its count while open (#461)`, async ({ page }) => {
    await openKit(page, width)
    const anchor = page.locator('main').getByTestId('multi-input').first().locator('xpath=..')
    await anchor.scrollIntoViewIfNeeded()
    const closed = await anchor.boundingBox()

    await anchor.getByTestId('multi-input').click()
    await page.getByTestId('multi-menu').waitFor()
    await expect(anchor.getByTestId('multi-count')).toHaveText(/^\d+ selected$/)
    const opened = await anchor.boundingBox()
    await page.keyboard.press('Escape')
    await page.getByTestId('multi-menu').waitFor({ state: 'detached' })
    const reclosed = await anchor.boundingBox()

    for (const box of [opened, reclosed]) {
      expect(Math.abs(box.width - closed.width)).toBeLessThan(0.5)
      expect(Math.abs(box.height - closed.height)).toBeLessThan(0.5)
      expect(Math.abs(box.x - closed.x)).toBeLessThan(0.5)
      expect(Math.abs(box.y - closed.y)).toBeLessThan(0.5)
    }
  })
}

const sheetOpeners = [
  ['a select', 'select-sheet', page => page.locator('main').getByTestId('select-trigger').first(), 'select-trigger'],
  ['a multi-select', 'multi-sheet', page => page.locator('main').getByTestId('multi-input').first(), 'multi-toggle'],
  ['a resource search', 'search-sheet', page => page.locator('main').getByTestId('search-input').first(), 'search-toggle'],
  ['the split button ⋮', 'kit-menu-sheet', page => page.getByTestId('kit-split').getByTestId('button-options'), 'button-options'],
]

async function settledSheet(page, testId) {
  const sheet = page.getByTestId(testId)
  await sheet.waitFor()
  await sheet.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => undefined))))
  return sheet
}

for (const hasTouch of [false, true]) {
  for (const [name, testId, opener, returnsTo] of sheetOpeners) {
    test(`kit at 390 with a ${hasTouch ? 'coarse' : 'fine'} pointer: ${name} opens as a bottom sheet along the bottom edge at full width, above a scrim, never scrolling the page sideways, and Escape closes it back to its field (#461)`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch })
      const page = await context.newPage()
      await page.goto(`${kitBase}/kit`)
      await page.getByTestId('kit-presence').getByTestId('field-presence-flag').first().waitFor()
      await page.waitForFunction(() => !!document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 120000 })
      const trigger = opener(page)
      await trigger.scrollIntoViewIfNeeded()
      await expect(async () => {
        hasTouch ? await trigger.tap() : await trigger.click()
        await expect(page.getByTestId(testId)).toBeVisible({ timeout: 500 })
      }).toPass()
      const sheet = await settledSheet(page, testId)

      const box = await sheet.boundingBox()
      expect(Math.abs(box.y + box.height - 844)).toBeLessThanOrEqual(1)
      expect(box.x).toBe(0)
      expect(box.width).toBe(390)
      expect(box.height).toBeLessThanOrEqual(844 * 0.7 + 1)
      expect(await page.getByTestId(`${testId}-scrim`).isVisible()).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
      expect(await sheet.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
      await sheet.locator('[role="option"], [role="menuitem"]').first().waitFor()
      const rows = await sheet.locator('[role="option"], [role="menuitem"]').evaluateAll(items => items.filter(item => item.getClientRects().length).map(item => item.getBoundingClientRect().height))
      expect(rows.length).toBeGreaterThan(0)
      expect(Math.min(...rows)).toBeGreaterThanOrEqual(44)

      await page.keyboard.press('Escape')
      await expect(page.getByTestId(testId)).toHaveCount(0)
      await expect.poll(() => trigger.evaluate((element, id) => {
        const field = element.closest('[data-testid="kit-split"], label + *, [data-cwa-field]') ?? element.parentElement.parentElement
        return document.activeElement?.getAttribute('data-testid') === id && field.contains(document.activeElement)
      }, returnsTo)).toBe(true)
      await context.close()
    })
  }
}

const modalSurfaces = [
  [390, 'a select sheet', 'select-sheet', page => page.locator('main').getByTestId('select-trigger').first()],
  [390, 'a multi-select sheet', 'multi-sheet', page => page.locator('main').getByTestId('multi-input').first()],
  [390, 'a resource search sheet', 'search-sheet', page => page.locator('main').getByTestId('search-input').first()],
  [390, 'the split button\'s menu sheet', 'kit-menu-sheet', page => page.getByTestId('kit-split').getByTestId('button-options')],
  [390, 'the resource stack sheet', 'resource-stack', page => page.getByTestId('kit-stack-open')],
  [390, 'a dialog', 'dialog', page => page.getByTestId('kit-dialog-open')],
  [390, 'a confirm', 'confirm-scrim', page => page.getByTestId('kit-confirm-simple')],
  [1280, 'a dialog', 'dialog', page => page.getByTestId('kit-dialog-open')],
  [1280, 'a confirm', 'confirm-scrim', page => page.getByTestId('kit-confirm-simple')],
]

for (const [width, name, testId, opener] of modalSurfaces) {
  test(`kit at ${width}: ${name} opened and closed right after hydration, once the saved lines have played, never crashes the page (#461)`, async ({ page }) => {
    let crashed = false
    page.on('crash', () => {
      crashed = true
    })
    await openKit(page, width)
    await page.waitForFunction(() => document.querySelector('[data-line="saved"]') && !document.getAnimations().some(animation => animation.animationName === 'cwa-line-saved' && animation.playState === 'running'))
    const trigger = opener(page)
    await trigger.scrollIntoViewIfNeeded()
    await expect(async () => {
      await trigger.click()
      await expect(page.getByTestId(testId)).toBeVisible({ timeout: 500 })
    }).toPass()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId(testId)).toHaveCount(0)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(crashed).toBe(false)
  })
}

async function openSheetAt390(page, opener, testId) {
  await openKit(page, 390)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForLoadState('networkidle')
  return reopenSheet(page, opener, testId)
}

async function reopenSheet(page, opener, testId) {
  const trigger = opener(page)
  await trigger.scrollIntoViewIfNeeded()
  await expect(async () => {
    await trigger.click()
    await expect(page.getByTestId(testId)).toBeVisible({ timeout: 500 })
  }).toPass()
  return settledSheet(page, testId)
}

async function dragGrip(page, testId, by, { slow = false, release = true } = {}) {
  const grip = await page.getByTestId(`${testId}-grip`).boundingBox()
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (const step of [0.25, 0.5, 0.75, 1]) {
    await page.mouse.move(x, y + by * step)
    slow && await page.waitForTimeout(60)
  }
  if (slow) {
    await page.waitForTimeout(150)
    await page.mouse.move(x, y + by + 1)
  }
  release && await page.mouse.up()
}

const sheetBottom = sheet => sheet.evaluate(element => element.getBoundingClientRect().bottom)

function trackSheet(page, testId) {
  return page.evaluate((testId) => {
    window.__sheetTops = []
    window.__sheetTracked = false
    const started = performance.now()
    const frame = () => {
      const sheet = document.querySelector(`[data-testid="${testId}"]`)
      window.__sheetTops.push(sheet ? Math.round(sheet.getBoundingClientRect().top) : null)
      if (performance.now() - started < 700) {
        requestAnimationFrame(frame)
        return
      }
      window.__sheetTracked = true
    }
    requestAnimationFrame(frame)
  }, testId)
}

async function sheetTops(page) {
  await page.waitForFunction(() => window.__sheetTracked)
  return page.evaluate(() => window.__sheetTops)
}

test('kit at 390: a select sheet slides up from below the screen, and slides back down before it goes once an option is tapped (#461)', async ({ page }) => {
  await openKit(page, 390)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForLoadState('networkidle')
  const trigger = page.locator('main').getByTestId('select-trigger').first()
  await trigger.scrollIntoViewIfNeeded()

  await trackSheet(page, 'select-sheet')
  await trigger.click()
  const opening = (await sheetTops(page)).filter(top => top !== null)
  const settledTop = opening.at(-1)
  expect(opening[0]).toBeGreaterThan(settledTop + (844 - settledTop) * 0.8)
  expect(new Set(opening).size).toBeGreaterThanOrEqual(5)
  expect(opening.every((top, index) => index === 0 || top <= opening[index - 1])).toBe(true)

  const option = page.getByTestId('select-sheet').locator('[role="option"]:not([data-state="checked"])').first()
  await trackSheet(page, 'select-sheet')
  await option.click()
  const closing = await sheetTops(page)
  const shown = closing.slice(0, closing.indexOf(null))
  expect(closing.indexOf(null)).toBeGreaterThan(0)
  expect(new Set(shown).size).toBeGreaterThanOrEqual(5)
  expect(shown.every((top, index) => index === 0 || top >= shown[index - 1])).toBe(true)
  expect(shown.at(-1)).toBeGreaterThan(settledTop + (844 - settledTop) * 0.8)
  await expect(trigger).toBeFocused()
})

test('kit at 390 with reduced motion: a select sheet appears and goes without sliding (#461)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openKit(page, 390)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForLoadState('networkidle')
  const trigger = page.locator('main').getByTestId('select-trigger').first()
  await trigger.scrollIntoViewIfNeeded()

  await trackSheet(page, 'select-sheet')
  await trigger.click()
  const opening = (await sheetTops(page)).filter(top => top !== null)
  expect(new Set(opening).size).toBe(1)

  await trackSheet(page, 'select-sheet')
  await page.getByTestId('select-sheet').locator('[role="option"]:not([data-state="checked"])').first().click()
  const closing = await sheetTops(page)
  expect(closing.indexOf(null)).toBeGreaterThan(0)
  expect(new Set(closing.slice(0, closing.indexOf(null))).size).toBe(1)
})

test('kit at 390: the split button ⋮ sheet follows a drag on its handle, springs back when let go short, and slides away and closes, choosing nothing, when dragged past (#461)', async ({ page }) => {
  const sheet = await openSheetAt390(page, page => page.getByTestId('kit-split').getByTestId('button-options'), 'kit-menu-sheet')
  const choice = await page.getByTestId('kit-menu-choice').textContent()
  expect(Math.abs(await sheetBottom(sheet) - 844)).toBeLessThanOrEqual(1)

  await dragGrip(page, 'kit-menu-sheet', 40, { slow: true, release: false })
  expect(Math.abs(await sheetBottom(sheet) - 885)).toBeLessThanOrEqual(2)
  await page.mouse.up()
  await expect.poll(() => sheetBottom(sheet)).toBeLessThanOrEqual(845)
  await expect(page.getByTestId('kit-menu-sheet')).toBeVisible()

  await dragGrip(page, 'kit-menu-sheet', 260)
  await expect(page.getByTestId('kit-menu-sheet')).toHaveCount(0)
  expect(await page.getByTestId('kit-menu-choice').textContent()).toBe(choice)
  await expect(page.getByTestId('kit-split').getByTestId('button-options')).toBeFocused()
})

test('kit at 1280: a disabled menu option is only greyed out, the arrow keys reach it, and Enter opens an alert with its reason over the open menu, whose OK puts focus back on it', async ({ page }) => {
  await openKit(page, 1280)
  const more = page.getByTestId('kit-split').getByTestId('button-options')
  await more.scrollIntoViewIfNeeded()
  await more.click()
  const menu = page.getByTestId('kit-menu')
  await expect(menu).toBeVisible()
  const disabled = menu.getByRole('menuitem', { name: 'Add to start or end', exact: true })
  await expect(disabled).toHaveAttribute('aria-disabled', 'true')
  expect(await disabled.evaluate(element => element.hasAttribute('aria-describedby'))).toBe(false)
  expect(await menu.innerText()).not.toContain('This group is full')
  await expect(menu.getByTestId('menu-item-why')).toHaveCount(0)
  const choice = await page.getByTestId('kit-menu-choice').textContent()

  await expect(async () => {
    await page.keyboard.press('ArrowDown')
    await expect(disabled).toBeFocused({ timeout: 100 })
  }).toPass()
  await page.keyboard.press('Enter')
  const alert = page.getByRole('alertdialog', { name: 'Can\'t add to start or end' })
  await expect(alert).toBeVisible()
  await expect(alert).toContainText('This group is full: 6 of 6 components.')
  await expect(alert.getByRole('button', { name: 'OK' })).toBeFocused()
  await expect(menu).toBeVisible()

  await alert.getByRole('button', { name: 'OK' }).click()
  await expect(alert).toHaveCount(0)
  await expect(menu).toBeVisible()
  await expect(disabled).toBeFocused()
  expect(await page.getByTestId('kit-menu-choice').textContent()).toBe(choice)

  await disabled.click({ force: true })
  await expect(alert).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(alert).toHaveCount(0)
  await expect(menu).toBeVisible()
  await expect(disabled).toBeFocused()
})

test('kit at 390: a tap on a disabled option in the menu sheet opens an alert with its reason, the sheet stays open, and OK puts focus back on the option', async ({ page }) => {
  const sheet = await openSheetAt390(page, page => page.getByTestId('kit-split').getByTestId('button-options'), 'kit-menu-sheet')
  const disabled = sheet.getByRole('menuitem', { name: 'Add to start or end', exact: true })
  await expect(disabled).toHaveAttribute('aria-disabled', 'true')
  expect(await sheet.innerText()).not.toContain('This group is full')
  const choice = await page.getByTestId('kit-menu-choice').textContent()

  await disabled.click({ force: true })
  const alert = page.getByRole('alertdialog', { name: 'Can\'t add to start or end' })
  await expect(alert).toBeVisible()
  await expect(alert).toContainText('This group is full: 6 of 6 components.')
  await expect(page.getByTestId('kit-menu-sheet')).toBeVisible()

  await alert.getByRole('button', { name: 'OK' }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByTestId('kit-menu-sheet')).toBeVisible()
  await expect(disabled).toBeFocused()
  expect(await page.getByTestId('kit-menu-choice').textContent()).toBe(choice)
})

test('kit at 390: a multi-select sheet stages its picks: Discard changes throws them away, and a swipe down applies them (#461)', async ({ page }) => {
  const opener = page => page.locator('main').getByTestId('multi-input').first()
  const field = page.locator('main').getByTestId('multi-input').first().locator('xpath=..')
  await openKit(page, 390)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForLoadState('networkidle')
  const saved = await field.getByTestId('multi-count').textContent()
  const sheet = await reopenSheet(page, opener, 'multi-sheet')
  const unchosen = sheet.locator('[role="option"][aria-selected="false"]:not([data-disabled])').first()
  const label = (await unchosen.textContent()).trim()

  await unchosen.click()
  await expect(sheet.getByTestId('multi-sheet-chip').filter({ hasText: label })).toHaveCount(1)
  expect(await field.getByTestId('multi-count').textContent()).toBe(saved)
  await page.getByTestId('multi-sheet-discard').click()
  await expect(page.getByTestId('multi-sheet')).toHaveCount(0)
  expect(await field.getByTestId('multi-count').textContent()).toBe(saved)

  const again = await reopenSheet(page, opener, 'multi-sheet')
  await again.locator('[role="option"]').filter({ hasText: label }).click()
  await dragGrip(page, 'multi-sheet', 40, { slow: true })
  await expect.poll(() => sheetBottom(again)).toBeLessThanOrEqual(845)
  expect(await field.getByTestId('multi-count').textContent()).toBe(saved)
  await dragGrip(page, 'multi-sheet', 300)
  await expect(page.getByTestId('multi-sheet')).toHaveCount(0)
  expect(await field.getByTestId('multi-count').textContent()).not.toBe(saved)
})

test('kit at 390: the resource search sheet keeps its content within the visual viewport as it shrinks, as it does when the on-screen keyboard rises (#461)', async ({ page }) => {
  await openKit(page, 390)
  await page.setViewportSize({ width: 390, height: 844 })
  const trigger = page.locator('main').getByTestId('search-input').first()
  await trigger.scrollIntoViewIfNeeded()
  await expect(async () => {
    await trigger.click()
    await expect(page.getByTestId('search-sheet')).toBeVisible({ timeout: 500 })
  }).toPass()
  const sheet = await settledSheet(page, 'search-sheet')
  await expect(page.getByTestId('search-sheet-input')).toBeFocused()
  const fits = () => sheet.evaluate((element) => {
    const viewport = window.visualViewport
    const box = element.getBoundingClientRect()
    const covered = parseFloat(getComputedStyle(element).paddingBottom)
    return { top: box.top, bottom: box.bottom - covered, height: box.height - covered, visibleTop: viewport.offsetTop, visibleBottom: viewport.offsetTop + viewport.height, visibleHeight: viewport.height, layout: window.innerHeight }
  })
  const full = await fits()
  expect(Math.abs(full.height - full.layout * 0.6)).toBeLessThanOrEqual(1)
  expect(Math.abs(full.bottom - full.layout)).toBeLessThanOrEqual(1)

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
  await expect.poll(async () => (await fits()).visibleHeight).toBeLessThan(500)
  await expect.poll(async () => {
    const shrunk = await fits()
    return shrunk.top >= shrunk.visibleTop && Math.abs(shrunk.bottom - shrunk.visibleBottom) <= 1 && shrunk.height <= shrunk.visibleHeight - 16 + 1
  }).toBe(true)
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 })
})

for (const hasTouch of [false, true]) {
  for (const width of widths) {
    const where = `${width} with a ${hasTouch ? 'coarse' : 'fine'} pointer`
    for (const open of [undefined, 'kit-dialog-open', 'kit-image-alt-dialog-open', 'kit-sim-dialogs-open']) {
      test(`kit at ${where}: every single-line field, grouped control, toggle row and button in a row shares one height ${open ? `in the dialog ${open} opens, on every tab` : 'on the page'}, and a toggle's switch is centred in its row (#461)`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch })
        const page = await context.newPage()
        await page.goto(`${kitBase}/kit`)
        await page.getByTestId('kit-presence').getByTestId('field-presence-flag').first().waitFor()
        expect(await page.evaluate('matchMedia("(pointer: coarse)").matches')).toBe(hasTouch)
        if (!open) {
          const onPage = await page.evaluate(controlRows)
          expect(onPage.rows).toBeGreaterThan(40)
          expect(onPage.problems).toEqual([])
          await context.close()
          return
        }
        await expect(async () => {
          await page.getByTestId(open).click()
          await expect(page.getByRole('dialog').first()).toBeVisible({ timeout: 500 })
        }).toPass()
        const tabs = await page.getByRole('dialog').first().getByRole('tab').all()
        for (const tab of tabs.length ? tabs : [undefined]) {
          if (tab) {
            await tab.click()
            await expect(tab).toHaveAttribute('aria-selected', 'true')
          }
          const inDialog = await page.evaluate(controlRows, '[role="dialog"]')
          expect(inDialog.rows).toBeGreaterThan(0)
          expect(inDialog.problems).toEqual([])
        }
        await context.close()
      })
    }
  }
}

function tabIndicator(dialog) {
  const tablist = dialog.querySelector('[role="tablist"]')
  const indicators = tablist.querySelectorAll('[data-testid="tab-indicator"]')
  const tab = tablist.querySelector('[role="tab"][aria-selected="true"]')
  const selected = tab.getBoundingClientRect()
  const bar = indicators[0].getBoundingClientRect()
  return {
    count: indicators.length,
    selected: tab.textContent.trim(),
    offLeft: Math.abs(bar.left - selected.left),
    offWidth: Math.abs(bar.width - selected.width),
    offBottom: Math.abs(bar.bottom - selected.bottom),
    height: bar.height,
    transitions: indicators[0].getAnimations().length,
  }
}

async function openKitDialog(page) {
  await expect(async () => {
    await page.getByTestId('kit-dialog-open').click()
    await expect(page.getByRole('dialog').first().getByRole('tab').first()).toBeVisible({ timeout: 500 })
  }).toPass()
  const dialog = page.getByRole('dialog').first()
  await dialog.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  return dialog
}

const twoFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))

for (const width of widths) {
  test(`kit at ${width}: one tab indicator sits under the selected tab, slides there when another tab is picked, and jumps there on resize and when the tab's width changes (#461)`, async ({ page }) => {
    await openKit(page, width)
    const dialog = await openKitDialog(page)
    const read = () => dialog.evaluate(tabIndicator)
    const settled = async () => {
      await dialog.evaluate(element => Promise.all(element.querySelector('[data-testid="tab-indicator"]').getAnimations().map(animation => animation.finished)))
      return read()
    }
    const under = (state, name) => {
      expect(state.count).toBe(1)
      expect(state.selected).toBe(name)
      expect(state.offLeft).toBeLessThanOrEqual(0.5)
      expect(state.offWidth).toBeLessThanOrEqual(0.5)
      expect(state.offBottom).toBeLessThanOrEqual(0.5)
      expect(state.height).toBe(2)
    }

    under(await settled(), 'Details')

    await dialog.getByRole('tab', { name: 'Info' }).click()
    const sliding = await read()
    expect(sliding.transitions).toBeGreaterThan(0)
    expect(sliding.offLeft).toBeGreaterThan(0.5)
    under(await settled(), 'Info')

    await page.setViewportSize({ width: width === 390 ? 360 : 1024, height: 900 })
    await page.evaluate(twoFrames)
    const resized = await read()
    expect(resized.transitions).toBe(0)
    under(resized, 'Info')

    await dialog.evaluate((element) => {
      const tab = element.querySelector('[role="tab"][aria-selected="true"]')
      tab.firstChild.textContent = 'Info and more'
    })
    await page.evaluate(twoFrames)
    const widened = await read()
    expect(widened.transitions).toBe(0)
    expect(widened.offWidth).toBeLessThanOrEqual(0.5)
    under(widened, 'Info and more')
  })
}

test('kit: under reduced motion the tab indicator jumps to the picked tab without a transition (#461)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openKit(page, 1280)
  const dialog = await openKitDialog(page)
  await dialog.getByRole('tab', { name: 'Info' }).click()
  const state = await dialog.evaluate(tabIndicator)
  expect(state.transitions).toBe(0)
  expect(state.selected).toBe('Info')
  expect(state.offLeft).toBeLessThanOrEqual(0.5)
  expect(state.offWidth).toBeLessThanOrEqual(0.5)
})

for (const width of widths) {
  test(`kit at ${width}: a segmented control and each of its segments keep the same box whichever segment is pressed (#461)`, async ({ page }) => {
    await openKit(page, width)
    const control = page.locator('main [data-testid="segmented"]').filter({ has: page.getByRole('button', { name: 'URL', exact: true }) }).first()
    await control.scrollIntoViewIfNeeded()
    const boxes = () => control.evaluate(root => [root, ...root.querySelectorAll('button')].map((element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      return { left, top, width, height }
    }))
    const pressed = []
    for (const name of ['URL', 'Page', 'URL']) {
      await control.getByRole('button', { name, exact: true }).click()
      await expect(control.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
      pressed.push(await boxes())
    }
    expect(pressed[0].length).toBe(3)
    expect(pressed[1]).toEqual(pressed[0])
    expect(pressed[2]).toEqual(pressed[0])
  })
}

function focusAreaAroundPressedButton() {
  document.addEventListener('mousedown', (event) => {
    const button = event.target.closest?.('button')
    if (button) {
      event.preventDefault()
      const area = button.parentElement.closest('[tabindex], a[href]')
      area ? area.focus() : document.activeElement?.blur()
    }
  })
}

for (const [tab, safariTouch] of [['kit', false], ['practice', false], ['kit', true], ['practice', true]]) {
  test(`kit ${tab}: every popover, menu and picker opened by a ${safariTouch ? 'tap in Safari, which focuses the area around a button and never the button,' : 'click'} closes when its trigger is ${safariTouch ? 'tapped' : 'clicked'} again (#461)`, async ({ browser }) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ hasTouch: safariTouch })
    const page = await context.newPage()
    safariTouch && await page.addInitScript(focusAreaAroundPressedButton)
    const press = (trigger, options) => safariTouch ? trigger.tap(options) : trigger.click(options)
    if (tab === 'kit') {
      await openKit(page, 1280)
    }
    else {
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.goto(`${kitBase}/kit?tab=practice`)
      await page.waitForFunction(() => !!document.querySelector('#__nuxt')?.__vue_app__, null, { timeout: 120000 })
      await expect(page.getByTestId('kit-practice-status')).toContainText('Selected: Title')
    }
    const triggers = page.locator('button[aria-haspopup]:not([disabled]):not([aria-disabled="true"])')
    const stayedOpen = []
    let toggled = 0
    for (let index = 0; index < await triggers.count(); index++) {
      const trigger = triggers.nth(index)
      if (!await trigger.isVisible()) {
        continue
      }
      await trigger.scrollIntoViewIfNeeded()
      await press(trigger)
      await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true')
      await press(trigger, { force: true })
      const name = await trigger.getAttribute('aria-label') ?? (await trigger.innerText()).trim()
      await expect.poll(() => trigger.getAttribute('aria-expanded')).not.toBe('true').catch(() => stayedOpen.push(name))
      toggled++
      for (let presses = 0; presses < 3 && await page.locator('[data-reka-popper-content-wrapper], [role="dialog"]').count(); presses++) {
        await page.keyboard.press('Escape')
      }
    }
    expect(stayedOpen).toEqual([])
    expect(toggled).toBeGreaterThan(tab === 'kit' ? 40 : 5)
    await context.close()
  })
}

function headingLook(heading) {
  const { x, width, height } = heading.getBoundingClientRect()
  const shown = [...heading.querySelectorAll('[data-testid="inline-edit-editor"], [data-testid="inline-edit-value"]')].find(element => element.getClientRects().length)
  const node = shown.firstChild
  const lines = new Map()
  for (let index = 0; index < node.length; index++) {
    if (node.data[index] === ' ') {
      continue
    }
    const range = document.createRange()
    range.setStart(node, index)
    range.setEnd(node, index + 1)
    const letter = range.getBoundingClientRect()
    const line = lines.get(Math.round(letter.top)) ?? { text: '', left: letter.left - x }
    lines.set(Math.round(letter.top), { text: line.text + node.data[index], left: line.left, right: letter.right - x })
  }
  return {
    box: { x, width, height },
    lines: [...lines.values()].map(({ text, left, right }) => ({ text, left: Math.round(left), right: Math.round(right) })),
    transform: getComputedStyle(shown).textTransform,
  }
}

for (const width of widths) {
  test(`at ${width}, editing a centred, uppercase, balanced heading where it sits keeps its box, lines and alignment, and it grows as more is typed`, async ({ page }) => {
    await openKit(page, width)
    const heading = page.getByTestId('kit-inline-edit-styled')
    const editor = heading.getByTestId('inline-edit-editor')
    const value = heading.getByTestId('inline-edit-value')
    const before = await heading.evaluate(headingLook)
    expect(before.lines.length).toBeGreaterThanOrEqual(2)
    expect(before.transform).toBe('uppercase')
    for (const line of before.lines) {
      expect(Math.abs(line.left - (before.box.width - line.right))).toBeLessThanOrEqual(2)
    }

    await value.click()
    await expect(editor).toBeFocused()
    expect(await heading.evaluate(headingLook)).toEqual(before)

    await page.keyboard.type(' and then for many more years in the same home as before')
    const longer = await heading.evaluate(headingLook)
    expect(longer.lines.length).toBeGreaterThan(before.lines.length)
    expect(longer.box.height).toBeGreaterThan(before.box.height)
    await page.keyboard.press('Enter')
    await expect(editor).toHaveCount(0)
    await expect(value).toBeFocused()
    expect(await heading.evaluate(headingLook)).toEqual(longer)
  })
}

test('typing a heading where it sits: spaces stay spaces, undo and redo work, and cut, paste and a drag keep its case and one line', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openKit(page, 1280)
  const heading = page.getByTestId('kit-inline-edit-styled')
  const editor = heading.getByTestId('inline-edit-editor')
  const stored = () => heading.getByTestId('inline-edit-value').textContent()
  await heading.getByTestId('inline-edit-value').click()
  await expect(editor).toBeFocused()

  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Oak  and ash ')
  expect(await stored()).toBe('Oak  and ash ')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await stored()).not.toBe('Oak  and ash ')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  expect(await stored()).toBe('Oak  and ash ')

  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+x')
  await expect.poll(stored).toBe('Add a title')
  await expect(editor).toHaveText('')
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(stored).toBe('Oak  and ash ')
  await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob(['<b>two</b><br><i>lines</i>'], { type: 'text/html' }),
    'text/plain': new Blob(['two\nlines'], { type: 'text/plain' }),
  })]))
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(stored).toBe('Oak  and ash two lines')
  expect(await editor.evaluate(element => element.childElementCount)).toBe(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(stored).toBe('Oak  and ash ')

  const at = (from, to) => editor.evaluate((element, [start, end]) => {
    const range = document.createRange()
    range.setStart(element.firstChild, start)
    range.setEnd(element.firstChild, end)
    const { left, right, top, height } = range.getBoundingClientRect()
    return { left, right, x: (left + right) / 2, y: top + height / 2 }
  }, [from, to])
  const word = await at(0, 3)
  const last = await at(9, 12)
  await page.mouse.dblclick(word.x, word.y)
  await page.mouse.move(word.x, word.y)
  await page.mouse.down()
  await page.waitForTimeout(400)
  await page.mouse.move(word.x + 20, word.y, { steps: 4 })
  await page.mouse.move(last.right - 1, last.y, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await stored()).replace(/\s+/g, '')).toBe('andashOak')
})

test('emptying a heading where it sits shows its placeholder and keeps its line, and Enter leaves it empty', async ({ page }) => {
  await openKit(page, 1280)
  const heading = page.getByTestId('kit-inline-edit-styled')
  const editor = heading.getByTestId('inline-edit-editor')
  await heading.getByTestId('inline-edit-value').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await expect(editor).toHaveAttribute('data-placeholder', 'Add a title')
  expect(await editor.evaluate(element => getComputedStyle(element, '::before').content)).toBe('"Add a title"')
  expect(await editor.textContent()).toBe('')
  const height = await heading.evaluate(element => element.offsetHeight)
  await page.keyboard.press('Enter')
  await expect(heading.getByTestId('inline-edit-value')).toHaveAttribute('aria-label', 'Edit Centred title: Add a title')
  expect(await heading.evaluate(element => element.offsetHeight)).toBe(height)
})
