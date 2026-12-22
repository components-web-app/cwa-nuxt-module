import { readFile } from 'node:fs/promises'
import * as Y from 'yjs'
import { expect, test } from './fixtures.mjs'
import { apiPrefix } from './api-client.mjs'
import { mercurePath } from './rehearsal.mjs'
import { articleTexts, collectionTexts, seedArticlePages, seedCollection, texts } from './seed.mjs'
import { controlRows } from './control-rows.mjs'

const notFoundResource = /^Failed to load resource: the server responded with a status of 404/
const refusedResource = /^Failed to load resource: the server responded with a status of 422/

class AssertionError extends Error {}

async function settledBox(locator) {
  await locator.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => undefined))))
  return locator.boundingBox()
}

function assert(condition, message) {
  if (!condition) {
    throw new AssertionError(message)
  }
}

async function eventually(check, message, timeout = 5000) {
  const deadline = Date.now() + timeout
  let last
  for (;;) {
    try {
      last = await check()
      if (last) {
        return last
      }
    }
    catch (error) {
      last = error
    }
    if (Date.now() > deadline) {
      throw new AssertionError(`${message}${last instanceof Error ? ` (${last.message})` : ''}`)
    }
    await new Promise(r => setTimeout(r, 100))
  }
}

async function openEditMode({ page, base, settle, seed }, path = seed.paths.home) {
  await page.goto(`${base}${path}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await page.locator('html[data-cwa-editing]').waitFor({ state: 'attached' })
}

async function select(page, text, { editable = true } = {}) {
  await page.getByText(text, { exact: true }).first().click()
  await page.getByTestId('component-menu').waitFor()
  editable && await page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: text }).first().waitFor()
}

async function selectableText(page, text) {
  await page.locator('.ProseMirror').filter({ hasText: text }).first().waitFor()
  const component = page.getByText(text, { exact: true }).first()
  await component.waitFor()
  await page.locator('[tabindex="0"]', { has: component }).first().waitFor()
  return component
}

async function startClone(page) {
  await select(page, texts.source)
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByTestId('component-menu-clone').click()
  await page.getByTestId('clone-mode-bar').waitFor()
}

function moveWrite(t) {
  return eventually(() => t.rehearsal.writes.find(w => w.method === 'POST' && w.path.endsWith('/move')), 'No move was POSTed')
}

async function binned(t, what = 'Nothing was moved to Trash') {
  const write = await eventually(() => t.rehearsal.writes.find(w => w.method === 'POST' && w.path.endsWith('/bin')), what)
  return write.path.slice(0, -'/bin'.length)
}

function removals(t) {
  return t.rehearsal.writes.filter(w => w.method === 'DELETE' || w.path.endsWith('/bin')).map(w => `${w.method} ${w.path}`)
}

function assertMove(write, componentIri, body) {
  assert(write.path === `${componentIri}/move`, `POSTed the move to ${write.path}`)
  assert(JSON.stringify(write.body) === JSON.stringify(body), `POSTed ${JSON.stringify(write.body)}`)
}

async function startMove(page, text = texts.source) {
  await select(page, text)
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByTestId('component-menu-move').click()
  await page.getByTestId('clone-mode-bar').waitFor()
}

function layoutLink(page, name) {
  return page.locator('header').getByRole('link', { name, exact: true })
}

function linkMenu(page) {
  return page.getByTestId('link-menu')
}

async function editLayoutLink(page, name) {
  await layoutLink(page, name).click()
  await dialogWith(page, 'Edit the shared layout?').getByRole('button', { name: 'Edit layout', exact: true }).click()
  await linkMenu(page).getByTestId('link-menu-edit').click()
}

async function visit(page, name) {
  await layoutLink(page, name).click()
  await page.getByTestId('clone-visit').click()
}

function dialogs(page) {
  return page.locator('[role="dialog"], [role="alertdialog"]')
}

function dialogWith(page, text) {
  return dialogs(page).filter({ hasText: text })
}

function cloneMenu(page) {
  return page.getByTestId('clone-menu').filter({ hasText: /Clone (Here|next to)/ })
}

function moveMenu(page) {
  return page.getByTestId('clone-menu').filter({ hasText: /Move (Here|next to)/ })
}

async function reasonsBehind(page, menu, name) {
  await menu.getByRole('menuitem', { name, exact: true }).click({ force: true })
  const alert = page.getByRole('alertdialog', { name })
  await alert.waitFor()
  return alert.locator(`[id="${await alert.getAttribute('aria-describedby')}"]`).innerText()
}

async function waitForNoMenu(page, message) {
  await eventually(async () => (await page.getByTestId('clone-menu').count()) === 0, message)
}

async function dialogTexts(page) {
  return (await dialogs(page).allInnerTexts()).join(' | ')
}

async function waitForNoDialog(page, message) {
  await eventually(async () => (await dialogs(page).count()) === 0, `${message}: ${await dialogTexts(page)}`)
}

async function visibleHighlights(page) {
  return page.getByTestId('clone-highlight').evaluateAll(els => els.map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, width: r.width, height: r.height }
  }).filter(r => r.width > 0 && r.height > 0))
}

async function boxesOf(page, text) {
  return page.getByText(text, { exact: true }).evaluateAll(els => els.map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, width: r.width, height: r.height }
  }))
}

function covers(highlight, box) {
  return highlight.top <= box.top + 1
    && highlight.left <= box.left + 1
    && highlight.top + highlight.height >= box.top + box.height - 1
    && highlight.left + highlight.width >= box.left + box.width - 1
}

async function assertEveryInstanceHighlighted(page, label) {
  await eventually(async () => {
    const boxes = await boxesOf(page, texts.source)
    const highlights = await visibleHighlights(page)
    return boxes.length > 0 && boxes.every(box => highlights.some(h => covers(h, box)))
  }, `${label}: not every instance of the source is highlighted`)
}

async function highlightsWithOrigin(page) {
  return page.getByTestId('clone-highlight').evaluateAll(els => els.map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, width: r.width, height: r.height, origin: el.dataset.origin === 'true', style: getComputedStyle(el).outlineStyle, thickness: Number.parseFloat(getComputedStyle(el).outlineWidth) }
  }).filter(r => r.width > 0 && r.height > 0))
}

async function addSecondSourceOnHome({ api, seed }) {
  await api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: seed.iris.source })
}

async function assertOnSecondPage({ page, base, settle, seed }) {
  await eventually(() => page.url() === `${base}${seed.paths.second}`, `Expected to be on ${seed.paths.second}, at ${page.url()}`)
  await page.getByText(texts.pageBOther, { exact: true }).waitFor()
  await settle()
}

async function assertCloneModeEnded(page, message) {
  await page.getByTestId('clone-mode-bar').waitFor({ state: 'detached' }).catch(() => {
    throw new AssertionError(message)
  })
}

async function sourceAbove(page, otherText) {
  const [source] = await boxesOf(page, texts.source)
  const [other] = await boxesOf(page, otherText)
  return source && other ? source.top < other.top : undefined
}

test('1. Visit on a layout link navigates, and clone mode, the bar and the highlight survive', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  assert(t.rehearsal.mercureSubscriptions > 0, 'The admin never subscribed to Mercure: the API\'s Link header was not read')
  await startClone(page)
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  assert(await page.getByTestId('clone-mode-bar').isVisible(), 'The clone mode bar was lost on navigation')
  await assertEveryInstanceHighlighted(page, 'After navigating')
})

test('2. a layout link clicked while page-scoped stays put, warns of the layout scope, and a Cancel there leaves the page scope', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  await startClone(page)
  await layoutLink(page, 'Second').click()
  const menu = cloneMenu(page)
  await menu.getByTestId('clone-scope').waitFor()
  assert((await menu.getByTestId('clone-scope').innerText()).includes('it will appear on every page using it'), 'The layout scope note is missing')
  assert(page.url() === `${base}${t.seed.paths.home}`, `Navigated to ${page.url()}`)
  await page.keyboard.press('Escape')
  await waitForNoMenu(page, 'Escape did not close the placement menu')
  assert(await page.getByTestId('clone-mode-bar').isVisible(), 'Escape on the placement menu ended clone mode')
  await settle()
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await cloneMenu(page).getByTestId('clone-option').first().waitFor()
  assert(!(await cloneMenu(page).getByTestId('clone-scope').count()), 'A page target after closing the menu has a scope note: the scope had been switched to the layout')
})

test('3. after navigating, a page click opens the target dialog and Add after clones the published IRI there', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  await page.getByText(texts.pageBOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  const post = await eventually(() => t.rehearsal.writes.find(w => w.method === 'POST' && w.path.endsWith('/_/component_positions')), 'No position was POSTed')
  assert(post.body.componentGroup === t.seed.iris.pageBGroup, `POSTed to ${post.body.componentGroup}`)
  assert(post.body.component === t.seed.iris.source, `POSTed component ${post.body.component}`)
  assert(post.body.after === t.seed.positions.bOther, `POSTed after ${post.body.after}`)
  await assertCloneModeEnded(page, 'Clone mode did not end')
  await eventually(async () => (await page.getByText(texts.source, { exact: true }).count()) === 2, 'The new instance did not render')
})

test('4. every on-screen instance of the source is highlighted, on each page', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await assertEveryInstanceHighlighted(page, 'On the first page')
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  await assertEveryInstanceHighlighted(page, 'On the second page')
})

test('5. Escape and Cancel end clone mode and clear the highlight, and a layout link clicked then asks to edit the layout before any menu, without navigating', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  for (const end of ['Escape', 'Cancel']) {
    await startClone(page)
    if (end === 'Escape') {
      await page.keyboard.press('Escape')
    }
    else {
      await page.getByTestId('clone-mode-bar').getByRole('button', { name: 'Cancel', exact: true }).click()
    }
    await assertCloneModeEnded(page, `${end} did not end clone mode`)
    await eventually(async () => (await visibleHighlights(page)).length === 0, `${end} left a highlight`)
    await layoutLink(page, 'Second').click()
    const confirm = dialogWith(page, 'Edit the shared layout?')
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).waitFor()
    assert(page.url() === `${base}${t.seed.paths.home}`, `${end} left the link navigating: at ${page.url()}`)
    assert(!(await linkMenu(page).count()), `After ${end} the link menu opened before the scope was confirmed`)
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
    await waitForNoDialog(page, 'Cancel did not close the confirm')
    await settle()
    assert(!(await linkMenu(page).count()), 'Cancel on the scope confirm opened the link menu')
  }
})

test('6. leaving edit mode during cloning, on either page, ends clone mode', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await assertCloneModeEnded(page, 'Done on the first page did not end clone mode')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await startClone(page)
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await assertCloneModeEnded(page, 'Done on the second page did not end clone mode')
})

test('7. Visit on a layout link shows no dialog or confirm and navigates', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Third')
  await eventually(() => page.url() === `${base}${t.seed.paths.third}`, `Expected /third, at ${page.url()}`)
  await page.getByText(texts.third, { exact: true }).waitFor()
  await settle()
  assert(await dialogs(page).count() === 0, `A dialog opened: ${await dialogTexts(page)}`)
})

test('8. a redirect route in clone mode lands on the target page and renders its content', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Redirect')
  await assertOnSecondPage(t)
})

test('9. in clone mode the page and layout are not blurred or hatched', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await page.locator('div#cwa-layout-page-overlay').waitFor({ state: 'attached' })
  await startClone(page)
  await settle()
  assert(!(await page.locator('div#cwa-layout-page-overlay').count()), 'The layout/page overlay is shown in clone mode')
})

test('10. a layout target where nothing can be placed asks nothing first and says why once, by the type\'s display name', async ({ cwa: t }) => {
  const { page, base } = t
  await openEditMode(t)
  await startClone(page)
  await layoutLink(page, 'Third').click()
  const menu = cloneMenu(page)
  const nothing = menu.getByTestId('clone-nothing')
  await nothing.waitFor()
  assert(await nothing.isDisabled(), 'Nothing can be placed here is enabled')
  assert(!(await menu.getByTestId('clone-option').count()), 'Options are listed although none allows the source')
  assert(!(await dialogWith(page, 'Edit the shared layout?').count()), 'It asked to edit the layout although nothing could be placed there')
  const reasons = await reasonsBehind(page, menu, 'Nothing can be placed here')
  assert(reasons === 'This group does not allow Body Text', `The reason is "${reasons}"`)
  assert(page.url() === `${base}${t.seed.paths.home}`, `Navigated to ${page.url()}`)
})

test('11. no highlight remains on a page that does not contain the source', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Third')
  await page.getByText(texts.third, { exact: true }).waitFor()
  await settle()
  await eventually(async () => (await page.getByTestId('clone-highlight').count()) === 0, `${await page.getByTestId('clone-highlight').count()} highlight element(s) remain`)
})

test('12. Move up in the Order tab PATCHes the group order and the page keeps the new order, also after a reload', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await eventually(async () => await sourceAbove(page, texts.pageAOther) === true, 'The fixture order is wrong')
  await select(page, texts.pageAOther)
  await page.getByRole('tab', { name: 'Order', exact: true }).click()
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.route(url => url.pathname.endsWith('/order'), async (route) => {
    route.request().method() === 'PATCH' && await held
    await route.continue()
  })
  await page.getByRole('button', { name: 'Move up', exact: true }).click()
  await page.locator('div#cwa-layout-page-overlay').waitFor({ state: 'attached' })
  const line = page.getByTestId('manager-saving-line')
  await line.locator('> *').first().waitFor({ state: 'attached' })
  await page.addStyleTag({ content: '[data-testid="manager-saving-line"], [data-testid="manager-saving-line"] * { pointer-events: auto !important; }' })
  const { onTop, track } = await line.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return { onTop: !!hit && element.contains(hit), track: getComputedStyle(element.firstElementChild).backgroundColor }
  })
  release()
  assert(onTop, 'Something covers the saving line above the manager bar while the order is saving')
  assert(!['transparent', 'rgba(0, 0, 0, 0)'].includes(track), `The saving line is not painted (${track})`)
  const patch = await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path === `${t.seed.iris.pageAGroup}/order`), 'No PATCH to the group order')
  assert(JSON.stringify(patch.body.componentPositions) === JSON.stringify([t.seed.positions.aOther, t.seed.positions.aSource]), `PATCHed ${JSON.stringify(patch.body)}`)
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === false, 'The order snapped back after the order response')
  await page.reload()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === false, 'The new order did not persist')
})

test('13. removing a component from one location moves its position to Trash and leaves the component', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await select(page, texts.source)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = dialogWith(page, 'Delete this component?')
  await dialog.getByRole('button', { name: 'Remove from here', exact: true }).click()
  const del = await binned(t)
  assert(del === t.seed.positions.aSource, `moved ${del} to Trash`)
  await eventually(async () => (await page.getByText(texts.source, { exact: true }).count()) === 0, 'The removed instance is still on the page')
  await settle()
  assert(await page.getByText(texts.pageAOther, { exact: true }).isVisible(), 'The other component went too')
  assert(await t.api.status(t.seed.iris.source) === 200, 'The component itself was deleted')
})

test('14. a clone whose source was deleted elsewhere ends clone mode with the source-gone message', async ({ cwa: t }) => {
  const { page } = t
  t.allowConsoleErrors(refusedResource)
  await openEditMode(t)
  await startClone(page)
  await t.api.remove(t.seed.iris.source)
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  await assertCloneModeEnded(page, 'Clone mode did not end when the API refused the deleted source')
  await page.getByText('The component being cloned no longer exists').first().waitFor()
})

test('15. clone mode has no Enable Navigation: its bar says to click where it should go, and after Visit the next click on the new page places the clone', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  assert(!(await page.getByRole('switch', { name: 'Enable Navigation' }).count()), 'Clone mode shows Enable Navigation')
  assert(await page.getByTestId('clone-mode-hint').innerText() === 'Click where it should go', `The bar says "${await page.getByTestId('clone-mode-hint').innerText()}"`)
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  await page.getByText(texts.pageBOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).waitFor()
})

test('16. Visit on a redirect link in clone mode ends on the target page, which is placeable at once', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Redirect')
  await assertOnSecondPage(t)
  await page.getByText(texts.pageBOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).waitFor()
})

test('17. the highlight comes back on a page with the source after visiting one without it, on a fresh page and on one shown from the route cache', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await startClone(page)
  for (const [name, text] of [['Third', texts.third], ['Home', texts.pageAOther], ['Third', texts.third], ['Second', texts.pageBOther], ['Third', texts.third], ['Second', texts.pageBOther]]) {
    await visit(page, name)
    await page.getByText(text, { exact: true }).waitFor()
    await settle()
    if (name === 'Third') {
      await eventually(async () => (await visibleHighlights(page)).length === 0, `${(await visibleHighlights(page)).length} highlight(s) on Third, which does not contain the source`)
    }
    else {
      await assertEveryInstanceHighlighted(page, `On ${name}`)
    }
  }
})

test('18. a second clone session after visiting a page without the source highlights only the source', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Third')
  await page.getByText(texts.third, { exact: true }).waitFor()
  await settle()
  await page.keyboard.press('Escape')
  await assertCloneModeEnded(page, 'Escape did not end clone mode')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  await layoutLink(page, 'Home').click()
  await eventually(() => page.url() === `${base}${t.seed.paths.home}`, `Expected /, at ${page.url()}`)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await startClone(page)
  await visit(page, 'Third')
  await page.getByText(texts.third, { exact: true }).waitFor()
  await settle()
  await eventually(async () => (await visibleHighlights(page)).length === 0, `${(await visibleHighlights(page)).length} highlight(s) on Third, which does not contain the source`)
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  await assertEveryInstanceHighlighted(page, 'On Second in the second session')
})

test('22. Visit to a page already visited, shown at once from the route cache, navigates without asking to place the clone', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  await visit(page, 'Home')
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await visit(page, 'Second')
  await assertOnSecondPage(t)
  assert(await dialogs(page).count() === 0, `A dialog opened: ${await dialogTexts(page)}`)
})

test('23. Move within a group POSTs the clicked position\'s move after its new neighbour, and the new order survives a reload', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await eventually(async () => await sourceAbove(page, texts.pageAOther) === true, 'The fixture order is wrong')
  await startMove(page)
  assert((await page.getByTestId('clone-mode-bar').innerText()).includes('Moving:'), 'The bar does not say Moving')
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await moveMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  assertMove(await moveWrite(t), t.seed.iris.source, { from: { componentPosition: t.seed.positions.aSource }, to: { componentGroup: t.seed.iris.pageAGroup, after: t.seed.positions.aOther } })
  assert(contentWrites(t).length === 1, `A move wrote more than once: ${JSON.stringify(contentWrites(t))}`)
  await assertCloneModeEnded(page, 'Move mode did not end')
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === false, 'The page did not show the new order')
  await page.reload()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === false, 'The new order did not persist')
})

test('24. Move to another page relocates only the clicked instance: it leaves Home, arrives on Third, and Second keeps its own', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  await startMove(page)
  await visit(page, 'Third')
  await page.getByText(texts.third, { exact: true }).waitFor()
  await page.getByText(texts.third, { exact: true }).click()
  await moveMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  assertMove(await moveWrite(t), t.seed.iris.source, { from: { componentPosition: t.seed.positions.aSource }, to: { componentGroup: t.seed.iris.pageCGroup, after: t.seed.positions.cThird } })
  await assertCloneModeEnded(page, 'Move mode did not end')
  await eventually(async () => (await page.getByText(texts.source, { exact: true }).count()) === 1, 'The moved component is not on Third')
  await settle()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await layoutLink(page, 'Home').click()
  await eventually(() => page.url() === `${base}${t.seed.paths.home}`, `Expected /, at ${page.url()}`)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  assert(await page.getByText(texts.source, { exact: true }).count() === 0, 'The moved component is still on Home')
  await layoutLink(page, 'Second').click()
  await assertOnSecondPage(t)
  assert(await page.getByText(texts.source, { exact: true }).count() === 1, 'The other instance on Second was moved too')
})

test('25. Move is not offered next to its own position, with the reason', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startMove(page)
  await page.getByText(texts.source, { exact: true }).click()
  const menu = moveMenu(page)
  const nothing = menu.getByTestId('clone-nothing')
  await nothing.waitFor()
  assert(await nothing.isDisabled(), 'Nothing can be placed here is enabled')
  assert(!(await menu.getByTestId('clone-option').count()), 'Add before or Add after is offered next to the position being moved')
  const reasons = await reasonsBehind(page, menu, 'Nothing can be placed here')
  assert(reasons.includes('This is where it already is'), `The reason is "${reasons}"`)
})

test('26. moving a layout component into the page warns that it will leave every other page', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await editLayoutLink(page, 'Second')
  await page.getByTestId('component-menu').waitFor()
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByTestId('component-menu-move').click()
  await page.getByTestId('clone-mode-bar').waitFor()
  await page.getByText(texts.pageAOther, { exact: true }).click()
  const note = moveMenu(page).getByTestId('move-leaves-layout')
  await note.waitFor()
  assert((await note.innerText()).includes('no longer appear on other pages'), `The note is "${await note.innerText()}"`)
  assert(!(await dialogWith(page, 'Edit the page?').count()), 'It asked to edit the page before an option was chosen')
})

test('27. a move whose position was deleted elsewhere ends move mode with the source-gone message', async ({ cwa: t }) => {
  const { page } = t
  t.allowConsoleErrors(notFoundResource, refusedResource)
  await openEditMode(t)
  await startMove(page)
  await t.api.remove(t.seed.positions.aSource)
  await placeInMove(page, texts.pageAOther, 'Add after')
  await assertCloneModeEnded(page, 'Move mode did not end when the API refused the deleted position')
  await page.getByText('The component being moved no longer exists').first().waitFor()
})

test('28. after a clone the new instance is selected and its outline flashes, and the flash then goes', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  await eventually(() => t.rehearsal.writes.find(w => w.method === 'POST' && w.path.endsWith('/_/component_positions')), 'No position was POSTed')
  await assertCloneModeEnded(page, 'Clone mode did not end')
  await eventually(async () => (await page.getByText(texts.source, { exact: true }).count()) === 2, 'The new instance did not render')
  await eventually(async () => {
    const [, placed] = await boxesOf(page, texts.source)
    const flashes = await page.getByTestId('clone-placed').evaluateAll(els => els.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, width: r.width, height: r.height }
    }))
    return flashes.length === 1 && covers(flashes[0], placed)
  }, 'The new instance did not flash')
  await page.getByTestId('component-menu').waitFor()
  await eventually(async () => {
    const [first, placed] = await boxesOf(page, texts.source)
    const focus = await page.locator('canvas.cwa\\:z-manager-focus + div').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, width: r.width, height: r.height }
    })
    return covers(focus, placed) && !covers(focus, first)
  }, 'The new instance is not the one selected')
  await eventually(async () => (await page.getByTestId('clone-placed').count()) === 0, 'The flash did not go', 4000)
})

test('29. after a move the moved instance is selected and its outline flashes', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startMove(page)
  await placeInMove(page, texts.pageAOther, 'Add after')
  await moveWrite(t)
  await assertCloneModeEnded(page, 'Move mode did not end')
  await eventually(async () => {
    const [moved] = await boxesOf(page, texts.source)
    const flashes = await page.getByTestId('clone-placed').evaluateAll(els => els.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, width: r.width, height: r.height }
    }))
    return flashes.length === 1 && moved && covers(flashes[0], moved) && await sourceAbove(page, texts.pageAOther) === false
  }, 'The moved instance did not flash where it landed')
  await page.getByTestId('component-menu').waitFor()
})

test('30. in clone and move mode the instance started from has a thicker outline than the other instance', async ({ cwa: t }) => {
  const { page, settle } = t
  await addSecondSourceOnHome(t)
  await openEditMode(t)
  await eventually(async () => (await page.getByText(texts.source, { exact: true }).count()) === 2, 'The second instance did not render')
  for (const start of [startClone, startMove]) {
    await start(page)
    await settle()
    await eventually(async () => {
      const [from, other] = await boxesOf(page, texts.source)
      const highlights = await highlightsWithOrigin(page)
      const origin = highlights.filter(h => h.origin)
      const rest = highlights.filter(h => !h.origin)
      return highlights.length === 2
        && origin.length === 1 && covers(origin[0], from) && origin[0].style === 'solid'
        && rest.length === 1 && covers(rest[0], other) && rest[0].style === 'solid' && origin[0].thickness > rest[0].thickness
    }, `${start.name}: the instance started from is not marked apart from the other: ${JSON.stringify(await highlightsWithOrigin(page))}`)
    await page.keyboard.press('Escape')
    await assertCloneModeEnded(page, 'Escape did not end the mode')
  }
})

test('31. switching scope in clone mode asks "Edit the page?" or "Edit the shared layout?" with Edit page or Edit layout and Cancel', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await editLayoutLink(page, 'Second')
  await page.getByTestId('component-menu').waitFor()
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByTestId('component-menu-clone').click()
  await page.getByTestId('clone-mode-bar').waitFor()
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  const toPage = dialogWith(page, 'Edit the page?')
  await toPage.getByRole('button', { name: 'Edit page', exact: true }).waitFor()
  assert(await toPage.getByRole('button', { name: 'Cancel', exact: true }).isVisible(), 'The page confirm has no Cancel')
  assert(!contentWrites(t).some(w => w.method === 'POST'), 'It placed before the scope was confirmed')
  await toPage.getByRole('button', { name: 'Edit page', exact: true }).click()
  await eventually(() => t.rehearsal.writes.find(w => w.method === 'POST' && w.path.endsWith('/_/component_positions')), 'No position was POSTed')
  await assertCloneModeEnded(page, 'Clone mode did not end')
  await page.getByTestId('component-menu').waitFor()
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByTestId('component-menu-clone').click()
  await page.getByTestId('clone-mode-bar').waitFor()
  await layoutLink(page, 'Third').click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  const toLayout = dialogWith(page, 'Edit the shared layout?')
  await toLayout.getByRole('button', { name: 'Edit layout', exact: true }).waitFor()
  await toLayout.getByRole('button', { name: 'Cancel', exact: true }).click()
  await waitForNoDialog(page, 'Cancel did not close the layout confirm')
  assert(contentWrites(t).filter(w => w.method === 'POST').length === 1, 'Cancel placed something')
  assert(await page.getByTestId('clone-mode-bar').isVisible(), 'Cancel ended clone mode')
})

test('32. the bar names the content as well as its type, and the dialog names the anchor', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  const bar = await page.getByTestId('clone-mode-source').innerText()
  assert(bar === `Cloning: Body Text — “${texts.source}”`, `The bar says "${bar}"`)
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await cloneMenu(page).getByText(`Clone next to “${texts.pageAOther}”`, { exact: true }).waitFor()
})

test('33. the options button is named More actions', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await select(page, texts.source)
  await page.getByTestId('component-menu').getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByTestId('component-menu-clone').waitFor()
})

async function arriveForPlacing({ page, settle }, link, text) {
  await visit(page, link)
  await page.getByText(text, { exact: true }).waitFor()
  await settle()
}

async function placeInMove(page, text, option) {
  for (let attempt = 1; ; attempt++) {
    await page.getByText(text, { exact: true }).click()
    const menu = moveMenu(page)
    const opened = await menu.locator('[data-testid="clone-option"], [data-testid="clone-nothing"]').first().waitFor({ timeout: 4000 }).then(() => true, () => false)
    if (!opened && attempt < 3) {
      continue
    }
    const button = menu.getByRole('menuitem', { name: option, exact: true })
    if (await button.count() || attempt === 3) {
      await button.click()
      return
    }
    await page.keyboard.press('Escape')
    await waitForNoMenu(page, 'Escape did not close the move menu')
  }
}

async function moveMenuOffers(page, text, options) {
  await select(page, text, options)
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByText('Add after', { exact: true }).waitFor()
  return await page.getByTestId('component-menu-move').count() > 0
}

test('36. Move out of a page-data slot into another page\'s group sends the slot\'s page data, and the slot then shows the template\'s fallback', async ({ cwa: t }) => {
  const { page, settle } = t
  const articles = await seedArticlePages(t.api, t.rehearsal.token, t.seed)
  await openEditMode(t, articles.paths.articleA)
  await startMove(page, articleTexts.slotA)
  await arriveForPlacing(t, 'Home', texts.pageAOther)
  await placeInMove(page, texts.pageAOther, 'Add after')
  assertMove(await moveWrite(t), articles.iris.slotA, { from: { pageData: articles.iris.articleA, property: 'htmlContent' }, to: { componentGroup: t.seed.iris.pageAGroup, after: t.seed.positions.aOther } })
  await assertCloneModeEnded(page, 'Move mode did not end')
  await page.getByText(articleTexts.slotA, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await layoutLink(page, 'Article A').click()
  await page.getByText(articleTexts.fallback, { exact: true }).waitFor()
  await settle()
  assert(await page.getByText(articleTexts.slotA, { exact: true }).count() === 0, 'The slot still shows the moved component')
})

test('37. Move from a group into an empty page-data slot sends the position and the slot\'s page data, and leaves the group', async ({ cwa: t }) => {
  const { page, settle } = t
  const articles = await seedArticlePages(t.api, t.rehearsal.token, t.seed)
  await openEditMode(t)
  await startMove(page, texts.pageAOther)
  await arriveForPlacing(t, 'Article B', articleTexts.fallback)
  await placeInMove(page, articleTexts.fallback, 'Use here')
  assertMove(await moveWrite(t), t.seed.iris.pageAOther, { from: { componentPosition: t.seed.positions.aOther }, to: { pageData: articles.iris.articleB, property: 'htmlContent' } })
  await assertCloneModeEnded(page, 'Move mode did not end')
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  assert(await page.getByText(articleTexts.fallback, { exact: true }).count() === 0, 'The slot still shows the template\'s fallback')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await layoutLink(page, 'Home').click()
  await page.getByText(texts.source, { exact: true }).waitFor()
  await settle()
  assert(await page.getByText(texts.pageAOther, { exact: true }).count() === 0, 'The moved component is still on Home')
})

test('38. Move from a page-data slot into the same slot on another page-data page sends both page data, and swaps what each page shows', async ({ cwa: t }) => {
  const { page, settle } = t
  const articles = await seedArticlePages(t.api, t.rehearsal.token, t.seed)
  await openEditMode(t, articles.paths.articleA)
  await startMove(page, articleTexts.slotA)
  await arriveForPlacing(t, 'Article B', articleTexts.fallback)
  await placeInMove(page, articleTexts.fallback, 'Use here')
  assertMove(await moveWrite(t), articles.iris.slotA, { from: { pageData: articles.iris.articleA, property: 'htmlContent' }, to: { pageData: articles.iris.articleB, property: 'htmlContent' } })
  await assertCloneModeEnded(page, 'Move mode did not end')
  await page.getByText(articleTexts.slotA, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await layoutLink(page, 'Article A').click()
  await page.getByText(articleTexts.fallback, { exact: true }).waitFor()
  await settle()
  assert(await page.getByText(articleTexts.slotA, { exact: true }).count() === 0, 'Article A still shows the moved component')
})

test('39. in move mode an occupied page-data slot is disabled with the reason, and the slot moved from is where it already is', async ({ cwa: t }) => {
  const { page } = t
  await seedArticlePages(t.api, t.rehearsal.token, t.seed)
  await openEditMode(t)
  await startMove(page, texts.pageAOther)
  await arriveForPlacing(t, 'Article A', articleTexts.slotA)
  await page.getByText(articleTexts.slotA, { exact: true }).click()
  const occupied = moveMenu(page)
  await occupied.getByTestId('clone-nothing').waitFor()
  assert(!(await occupied.getByTestId('clone-option').count()), 'Use here is offered on an occupied slot')
  const occupiedReasons = await reasonsBehind(page, occupied, 'Nothing can be placed here')
  assert(occupiedReasons.includes('This field already holds Body Text: a move cannot replace it'), `The reason is "${occupiedReasons}"`)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await waitForNoMenu(page, 'Escape did not close the move menu')
  await page.keyboard.press('Escape')
  await assertCloneModeEnded(page, 'Escape did not end move mode')

  await startMove(page, articleTexts.slotA)
  await page.getByText(articleTexts.slotA, { exact: true }).click()
  const itself = moveMenu(page)
  await itself.getByTestId('clone-nothing').waitFor()
  assert(!(await itself.getByTestId('clone-option').count()), 'Use here is offered on the slot moved from')
  const itselfReasons = await reasonsBehind(page, itself, 'Nothing can be placed here')
  assert(itselfReasons.includes('This is where it already is'), `The reason is "${itselfReasons}"`)
  assert(contentWrites(t).length === 0, `Something was written: ${JSON.stringify(contentWrites(t))}`)
})

test('40. Move is never offered from a page-data slot showing the template\'s fallback', async ({ cwa: t }) => {
  const { page } = t
  const articles = await seedArticlePages(t.api, t.rehearsal.token, t.seed)
  await openEditMode(t, articles.paths.articleB)
  assert(!await moveMenuOffers(page, articleTexts.fallback, { editable: false }), 'Move is offered from a slot showing the template\'s fallback')
})

test('19. Escape on the shared delete dialog cancels it and Delete works again', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await select(page, texts.source)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  const deleteButton = page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true })
  await deleteButton.click()
  await dialogWith(page, 'Delete this component?').getByText('Delete this component?').waitFor()
  await page.keyboard.press('Escape')
  await waitForNoDialog(page, 'Escape did not close the delete dialog')
  await eventually(() => deleteButton.isEnabled(), 'Delete stayed disabled after Escape')
  await deleteButton.click()
  await dialogWith(page, 'Delete this component?').getByText('Delete this component?').waitFor()
  assert(!removals(t).length, 'Escape deleted something')
})

test('20. the shared delete dialog focuses Remove from here, so Enter removes just this one', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await select(page, texts.source)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = dialogWith(page, 'Delete this component?')
  const here = dialog.getByRole('button', { name: 'Remove from here', exact: true })
  await eventually(() => here.evaluate(el => el === document.activeElement), 'Remove from here is not focused')
  await page.keyboard.press('Enter')
  const del = await binned(t, 'Enter moved nothing to Trash')
  assert(del === t.seed.positions.aSource, `Enter moved ${del} to Trash`)
  assert(await t.api.status(t.seed.iris.source) === 200, 'Enter deleted the component from every location')
})

test('21. cloning a layout component within the layout still says it appears on every page', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await editLayoutLink(page, 'Second')
  await page.getByTestId('component-menu').waitFor()
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await page.getByTestId('component-menu-clone').click()
  await page.getByTestId('clone-mode-bar').waitFor()
  await layoutLink(page, 'Third').click()
  const scope = cloneMenu(page).getByTestId('clone-scope')
  await scope.waitFor()
  assert((await scope.innerText()).includes('every page'), `The layout note is "${await scope.innerText()}"`)
})

test('34. a shared component shows how many places it is used in beside the publish button; an unshared one shows nothing', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await select(page, texts.source)
  const badge = page.getByTestId('component-usage-badge')
  await badge.waitFor()
  assert(await badge.innerText() === 'Shared · 2 places', `The badge says "${await badge.innerText()}"`)
  await eventually(async () => {
    const [badgeBox, menuBox] = [await badge.boundingBox(), await page.getByTestId('component-menu').getByTestId('button-options').boundingBox()]
    return badgeBox && menuBox && badgeBox.x + badgeBox.width <= menuBox.x && Math.abs((badgeBox.y + badgeBox.height / 2) - (menuBox.y + menuBox.height / 2)) < 8
  }, 'The badge is not just left of the publish button, in the same row')
  await select(page, texts.pageAOther)
  await eventually(async () => (await badge.count()) === 0, 'An unshared component shows the badge')
})

test('35. selecting a component outlines its other copies on the page, not the selected one', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await startClone(page)
  await page.getByText(texts.pageAOther, { exact: true }).click()
  await cloneMenu(page).getByRole('menuitem', { name: 'Add after', exact: true }).click()
  await assertCloneModeEnded(page, 'Clone mode did not end')
  await eventually(async () => (await page.getByText(texts.source, { exact: true }).count()) === 2, 'The clone did not render')
  await settle()
  await page.getByText(texts.source, { exact: true }).first().click()
  await page.getByTestId('component-menu').waitFor()
  const outlineBoxes = async () => page.getByTestId('shared-instance-outline').evaluateAll(els => els.map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, width: r.width, height: r.height }
  }))
  await eventually(async () => {
    const [selected, copy] = await boxesOf(page, texts.source)
    const found = await outlineBoxes()
    return found.length === 1 && covers(found[0], copy) && !covers(found[0], selected)
  }, `The outlines are ${JSON.stringify(await outlineBoxes())}`)
  await page.keyboard.press('Escape')
  await select(page, texts.pageAOther)
  await eventually(async () => (await page.getByTestId('shared-instance-outline').count()) === 0, 'An outline stayed after selecting an unshared component')
})

test.describe('the list of places behind the shared badge', () => {
  test('41. the shared badge lists the pages a component is on, marking this page and linking the other', async ({ cwa: t }) => {
    const { page } = t
    await openEditMode(t)
    await select(page, texts.source)
    await page.getByTestId('component-usage-badge').click()
    const list = page.getByTestId('component-usage-list')
    await list.waitFor()
    const rows = await list.getByTestId('component-usage-location').allInnerTexts()
    assert(rows.length === 2, `The list has ${rows.length} rows: ${JSON.stringify(rows)}`)
    assert(rows[0].includes('E2E page a') && rows[0].includes('This page'), `The first row is "${rows[0]}"`)
    assert(rows[1].includes('E2E page b') && !rows[1].includes('This page'), `The second row is "${rows[1]}"`)
    assert(await list.getByRole('link', { name: 'E2E page a', exact: true }).count() === 0, 'This page is linked')
    assert(await list.getByRole('link', { name: 'E2E page b', exact: true }).count() === 1, 'The other page is not linked')
    assert(await list.getByTestId('component-usage-more').count() === 0, 'The list says there are more places')
  })

  test('42. following a page in the shared list while editing goes there and stays in edit mode', async ({ cwa: t }) => {
    const { page } = t
    await openEditMode(t)
    await select(page, texts.source)
    await page.getByTestId('component-usage-badge').click()
    await page.getByTestId('component-usage-list').getByRole('link', { name: 'E2E page b', exact: true }).click()
    await assertOnSecondPage(t)
    assert(!page.url().includes('cwa_force'), `The address kept cwa_force: ${page.url()}`)
    assert(await page.getByTestId('component-usage-list').count() === 0, 'The list stayed open')
    await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  })
})

test('43. a click on a target in clone mode outlines it in solid blue at once and opens the menu at the click point, and Escape or a click outside closes the menu and keeps clone mode on', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  const box = await page.getByText(texts.pageAOther, { exact: true }).boundingBox()
  const point = { x: box.x + 10, y: box.y + box.height / 2 }
  await page.mouse.click(point.x, point.y)
  const menu = cloneMenu(page)
  await menu.getByTestId('clone-option').first().waitFor()
  const outline = page.getByTestId('clone-target')
  const drawn = await outline.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return { top: r.top, left: r.left, width: r.width, height: r.height, style: style.outlineStyle, color: style.outlineColor }
  })
  const [targetBox] = await boxesOf(page, texts.pageAOther)
  assert(covers(drawn, targetBox), `The target outline ${JSON.stringify(drawn)} does not cover the target ${JSON.stringify(targetBox)}`)
  assert(drawn.style === 'solid' && drawn.color === 'rgb(37, 99, 235)', `The target outline is ${drawn.style} ${drawn.color}, not solid blue`)
  const sourceColors = await page.getByTestId('clone-highlight').evaluateAll(els => els.map(el => getComputedStyle(el).outlineColor))
  assert(sourceColors.length > 0 && !sourceColors.includes(drawn.color), `The target outline has the source outline's colour: ${JSON.stringify(sourceColors)}`)
  const menuBox = await settledBox(menu)
  assert(Math.abs(menuBox.x - point.x) <= 2 && menuBox.y >= point.y && menuBox.y - point.y <= 8, `The menu is at ${JSON.stringify(menuBox)}, not at the click point ${JSON.stringify(point)}`)

  await page.keyboard.press('Escape')
  await waitForNoMenu(page, 'Escape did not close the menu')
  await eventually(async () => (await outline.count()) === 0, 'The target outline stayed after the menu closed')
  assert(await page.getByTestId('clone-mode-bar').isVisible(), 'Escape on the menu ended clone mode')

  await page.mouse.click(point.x, point.y)
  await menu.getByTestId('clone-option').first().waitFor()
  await page.getByTestId('clone-mode-source').click()
  await waitForNoMenu(page, 'A click outside did not close the menu')
  assert(await page.getByTestId('clone-mode-bar').isVisible(), 'A click outside the menu ended clone mode')
  assert(contentWrites(t).length === 0, `Something was written: ${JSON.stringify(contentWrites(t))}`)
})

test('44. where nothing can be placed the menu has one disabled row whose alert gives the reasons on click, and Escape closes the alert before the menu', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startMove(page)
  await page.getByText(texts.source, { exact: true }).click()
  const menu = moveMenu(page)
  const nothing = menu.getByTestId('clone-nothing')
  await nothing.waitFor()
  assert(await nothing.innerText() === 'Nothing can be placed here', `The row says "${await nothing.innerText()}"`)
  assert(await nothing.isDisabled(), 'Nothing can be placed here is enabled')
  assert(!(await menu.innerText()).includes('This is where it already is'), 'The reason shows in the menu before the row is chosen')
  const reasons = await reasonsBehind(page, menu, 'Nothing can be placed here')
  assert(reasons.includes('This is where it already is'), `The reasons are "${reasons}"`)

  await page.keyboard.press('Escape')
  await eventually(async () => (await page.getByRole('alertdialog').count()) === 0, 'Escape did not close the alert')
  assert(await menu.isVisible(), 'Escape on the alert closed the menu too')
  await page.keyboard.press('Escape')
  await waitForNoMenu(page, 'The second Escape did not close the menu')
  assert(await page.getByTestId('clone-mode-bar').isVisible(), 'Escape on the menu ended move mode')
})

test('45. near the right edge of the window the placement menu shifts left to stay on screen', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await startClone(page)
  const target = page.getByText(texts.pageAOther, { exact: true })
  const box = await target.boundingBox()
  const viewport = page.viewportSize()
  const point = { x: box.x + box.width - 10, y: box.y + box.height / 2 }
  assert(point.x + 220 > viewport.width, `The click at ${point.x} is not near the right edge of the ${viewport.width}px window`)
  assert(await target.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), point), 'The target is covered at the click point')
  await page.mouse.click(point.x, point.y)
  const menu = cloneMenu(page)
  await menu.getByTestId('clone-option').first().waitFor()
  await eventually(async () => {
    const m = await settledBox(menu)
    return m && m.x >= 0 && m.x + m.width <= viewport.width && m.x < point.x && m.y >= point.y
  }, `The menu ${JSON.stringify(await menu.boundingBox())} is not on screen below ${JSON.stringify(point)} in the ${JSON.stringify(viewport)} window`)
})

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function presenceSent(t, matches, message) {
  return eventually(() => t.rehearsal.realtime.find(body => body?.event === 'presence' && matches(body.data ?? {})), `${message}: ${JSON.stringify(t.rehearsal.realtime)}`)
}

function peerPresence(t, { key, name, page, state = 'viewing' }) {
  return {
    '@type': 'CwaRealtimeEvent',
    'v': 1,
    'clientId': `00000000-0000-4000-8000-${key.padStart(12, '0')}`,
    'user': { id: `/users/e2e-${t.rehearsal.token}-${key}`, name },
    'event': 'presence',
    'iri': null,
    'data': { v: 1, page, state },
    'sentAt': '2001-01-01T00:00:00.000000+00:00',
    'expiresAt': '2001-01-01T00:03:00.000000+00:00',
  }
}

function managerPanel(page) {
  return page.locator('.cwa\\:z-manager')
}

function managerInput(page) {
  return managerPanel(page).locator('input')
}

async function selectLayoutLink(t, name) {
  const { page } = t
  await editLayoutLink(page, name)
  await page.getByTestId('component-menu').waitFor()
  return presenceSent(t, data => data.state === 'selected' && !!data.component, 'No selected presence was sent for the link')
}

test.describe('presence', () => {
  test('46. an admin\'s tab announces it is viewing the page on load, and the component and position it selects', async ({ cwa: t }) => {
    const { page, seed } = t
    await openEditMode(t)
    const viewing = await presenceSent(t, data => data.state === 'viewing' && data.page === seed.iris.pageA, 'No viewing presence was sent for the page')
    assert(uuid.test(viewing.clientId), `The client id is "${viewing.clientId}"`)
    assert(typeof viewing.data.device === 'string' && viewing.data.device.length > 0, `The device is ${JSON.stringify(viewing.data.device)}`)
    await select(page, texts.pageAOther)
    const selected = await presenceSent(t, data => data.component === seed.iris.pageAOther, 'No presence was sent for the selected component')
    assert(selected.clientId === viewing.clientId, `The client id changed from ${viewing.clientId} to ${selected.clientId}`)
    assert(JSON.stringify(selected.data) === JSON.stringify({ v: 1, page: seed.iris.pageA, state: 'editing', device: viewing.data.device, component: seed.iris.pageAOther, componentPosition: seed.positions.aOther, field: 'html' }), `Sent ${JSON.stringify(selected.data)}`)
  })

  test('47. another admin on this page shows as initials in the header, one on another page as +1 elsewhere, the list names both with their page, and left removes them', async ({ cwa: t }) => {
    const { page, base, seed, settle } = t
    await page.goto(`${base}${seed.paths.home}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
    await settle()
    await layoutLink(page, 'Second').click()
    await assertOnSecondPage(t)
    await layoutLink(page, 'Home').click()
    await eventually(() => page.url() === `${base}${seed.paths.home}`, `Expected to be on ${seed.paths.home}, at ${page.url()}`)
    await page.getByText(texts.pageAOther, { exact: true }).waitFor()
    await settle()
    await presenceSent(t, data => data.page === seed.iris.pageA, 'No presence was sent for the page')
    await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')

    const here = peerPresence(t, { key: '1', name: 'Pat Peer', page: seed.iris.pageA })
    const elsewhere = peerPresence(t, { key: '2', name: 'Robin Remote', page: seed.iris.pageB })
    t.publish(here)
    t.publish(elsewhere)

    const indicator = page.getByTestId('presence-indicator')
    await eventually(async () => (await indicator.getByTestId('presence-avatar').allInnerTexts()).join(',') === 'PP', `The avatars are ${JSON.stringify(await indicator.getByTestId('presence-avatar').allInnerTexts())}`)
    const others = indicator.getByTestId('presence-elsewhere')
    await eventually(async () => (await others.allInnerTexts()).join() === '+1 elsewhere', `The header says ${JSON.stringify(await others.allInnerTexts())}`)

    await indicator.click()
    const rows = page.getByTestId('presence-list').getByTestId('presence-row')
    await eventually(async () => (await rows.count()) === 2, `The list has ${await rows.count()} rows`)
    const [first, second] = await rows.allInnerTexts()
    assert(first.includes('Pat Peer') && first.includes('This page') && first.includes('Viewing'), `The first row is "${first}"`)
    assert(second.includes('Robin Remote') && second.includes('E2E page b') && !second.includes('This page'), `The second row is "${second}"`)
    await page.keyboard.press('Escape')
    await page.getByTestId('presence-list').waitFor({ state: 'detached' })

    t.publish({ ...here, data: { v: 1, page: seed.iris.pageA, state: 'left' } })
    await eventually(async () => (await indicator.getByTestId('presence-avatar').count()) === 0, 'The avatar stayed after its tab left')
    const remaining = await others.allInnerTexts()
    assert(remaining.join() === '+1 elsewhere', `The header says ${JSON.stringify(remaining)} after the tab on this page left`)
    t.publish({ ...elsewhere, data: { v: 1, page: seed.iris.pageB, state: 'left' } })
    await eventually(async () => (await indicator.count()) === 0, 'The indicator stayed after every other tab left')
  })

  test('48. focusing a field in the manager panel sends editing with the component and the field, and blurring it sends selected again', async ({ cwa: t }) => {
    const { page, seed } = t
    await openEditMode(t)
    const selected = await selectLayoutLink(t, 'Third')
    await page.getByRole('tab', { name: 'Label', exact: true }).click()
    const input = managerInput(page)
    await input.focus()
    const editing = await presenceSent(t, data => data.state === 'editing', 'No editing presence was sent on focus')
    assert(JSON.stringify(editing.data) === JSON.stringify({ v: 1, page: seed.iris.pageA, state: 'editing', device: selected.data.device, component: selected.data.component, componentPosition: selected.data.componentPosition, field: 'label' }), `Sent ${JSON.stringify(editing.data)}`)
    const sentBeforeBlur = t.rehearsal.realtime.length
    await input.evaluate(el => el.blur())
    const back = await eventually(() => t.rehearsal.realtime.slice(sentBeforeBlur).find(body => body?.event === 'presence'), 'Nothing was sent on blur')
    assert(JSON.stringify(back.data) === JSON.stringify(selected.data), `Sent ${JSON.stringify(back.data)} on blur`)
    assert(contentWrites(t).length === 0, `Something was written: ${JSON.stringify(contentWrites(t))}`)
  })

  test('49. another admin editing a component on this page outlines it with their name flag, and left removes the outline', async ({ cwa: t }) => {
    const { page, seed } = t
    await openEditMode(t)
    await presenceSent(t, data => data.page === seed.iris.pageA, 'No presence was sent for the page')
    await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')
    const peer = peerPresence(t, { key: '1', name: 'Pat Peer', page: seed.iris.pageA })
    t.publish({ ...peer, data: { v: 1, page: seed.iris.pageA, state: 'editing', component: seed.iris.pageAOther, componentPosition: seed.positions.aOther } })
    const outline = page.getByTestId('peer-outline')
    await eventually(async () => (await outline.count()) === 1, `There are ${await outline.count()} outlines`)
    const drawnBox = () => outline.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, width: r.width, height: r.height }
    })
    await eventually(async () => covers(await drawnBox(), (await boxesOf(page, texts.pageAOther))[0]), 'The outline never covered the component')
    const flag = outline.getByTestId('peer-flag')
    assert(await flag.innerText() === 'Pat Peer is editing', `The flag says "${await flag.innerText()}"`)
    assert(await flag.getAttribute('data-faded') === null, 'The flag is faded as soon as it appears')
    t.publish({ ...peer, data: { v: 1, page: seed.iris.pageA, state: 'left' } })
    await eventually(async () => (await outline.count()) === 0, 'The outline stayed after its tab left')
  })

  test('50. another admin focused on the same field shows their name flag on the kit input, and it goes when they leave', async ({ cwa: t }) => {
    const { page, seed } = t
    await openEditMode(t)
    const selected = await selectLayoutLink(t, 'Third')
    await page.getByRole('tab', { name: 'Label', exact: true }).click()
    await managerInput(page).waitFor()
    await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')
    const peer = peerPresence(t, { key: '1', name: 'Pat Peer', page: seed.iris.pageA })
    const { component, componentPosition } = selected.data
    t.publish({ ...peer, data: { v: 1, page: seed.iris.pageA, state: 'editing', component, componentPosition, field: 'label' } })
    const flag = managerPanel(page).getByTestId('field-presence-flag')
    await eventually(async () => (await flag.count()) === 1, 'The field flag did not show')
    assert(await flag.innerText() === 'Pat Peer', `The field flag says "${await flag.innerText()}"`)
    const [fieldBox, inputBox] = [await managerPanel(page).getByTestId('field-presence').boundingBox(), await managerInput(page).boundingBox()]
    assert(covers({ top: fieldBox.y, left: fieldBox.x, width: fieldBox.width, height: fieldBox.height }, { top: inputBox.y, left: inputBox.x, width: inputBox.width, height: inputBox.height }), `The field outline ${JSON.stringify(fieldBox)} does not cover the input ${JSON.stringify(inputBox)}`)
    const [rowBox, flagBox] = [await managerPanel(page).getByTestId('manager-tab').boundingBox(), await flag.boundingBox()]
    assert(flagBox.y >= rowBox.y + 2 && flagBox.y < fieldBox.y && flagBox.y + flagBox.height <= fieldBox.y + fieldBox.height / 2, `The field flag ${JSON.stringify(flagBox)} is not on the field's top edge ${JSON.stringify(fieldBox)} at least 2px inside the bar row ${JSON.stringify(rowBox)}`)
    const glyphs = await flag.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return { top: range.getBoundingClientRect().top, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
    })
    assert(glyphs.top >= rowBox.y, `The flag's text starts at ${glyphs.top}, above the bar row at ${rowBox.y}`)
    assert(glyphs.scrollHeight <= glyphs.clientHeight, `The flag's text is ${glyphs.scrollHeight}px tall in a ${glyphs.clientHeight}px flag, so it is clipped`)
    const ring = await managerPanel(page).getByTestId('field-presence').evaluate(el => getComputedStyle(el).boxShadow)
    assert(ring.includes('inset') && ring.includes('2px'), `The peer ring is ${ring}, not a 2px inset ring`)
    await managerInput(page).focus()
    await eventually(async () => (await flag.innerText()) === 'Pat Peer is editing this too', `Focused, the flag says "${await flag.innerText()}"`)
    const focusedRing = await managerPanel(page).getByTestId('field-presence').evaluate(el => getComputedStyle(el).boxShadow)
    assert(focusedRing === 'none', `The peer ring ${focusedRing} is still drawn under your own focus ring`)
    await managerInput(page).evaluate(el => el.blur())
    await eventually(async () => (await flag.innerText()) === 'Pat Peer', `Blurred, the flag says "${await flag.innerText()}"`)
    t.publish({ ...peer, data: { v: 1, page: seed.iris.pageA, state: 'left' } })
    await eventually(async () => (await flag.count()) === 0, 'The field flag stayed after its tab left')
  })
})

async function clickTextEnd(locator) {
  await locator.scrollIntoViewIfNeeded()
  const point = await locator.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rect = [...range.getClientRects()].at(-1)
    return { x: rect.right - 1, y: rect.top + rect.height / 2 }
  })
  await locator.page().mouse.click(point.x, point.y)
}

function editorParagraph(page, text) {
  return page.locator('.ProseMirror p').filter({ hasText: text })
}

async function placeCaret(page, text, edge) {
  const point = await editorParagraph(page, text).evaluate((paragraph, atStart) => {
    const range = document.createRange()
    range.selectNodeContents(paragraph)
    const rects = [...range.getClientRects()]
    const rect = atStart ? rects[0] : rects.at(-1)
    return { x: atStart ? rect.left + 1 : rect.right - 1, y: rect.top + rect.height / 2 }
  }, edge === 'start')
  await page.mouse.click(point.x, point.y)
}

function caretOffset(page, text) {
  return editorParagraph(page, text).evaluate((paragraph) => {
    const selection = window.getSelection()
    if (!selection.isCollapsed || !paragraph.contains(selection.focusNode)) {
      return -1
    }
    const range = document.createRange()
    range.setStart(paragraph, 0)
    range.setEnd(selection.focusNode, selection.focusOffset)
    const before = range.cloneContents()
    before.querySelectorAll('[data-remote-cursor]').forEach(cursor => cursor.remove())
    return before.textContent.length
  })
}

function editorTexts(page) {
  return page.locator('.ProseMirror p').evaluateAll(paragraphs => paragraphs.map((paragraph) => {
    const shown = paragraph.cloneNode(true)
    shown.querySelectorAll('[data-remote-cursor]').forEach(cursor => cursor.remove())
    return shown.textContent
  }))
}

function realtimeEvent(t, { key, name, event, iri, data }) {
  return { ...peerPresence(t, { key, name, page: null }), event, iri, data }
}

function htmlWrite(t, iri, includes, from = 0) {
  return eventually(() => t.rehearsal.writes.slice(from).find(w => w.method === 'PATCH' && w.path === iri && w.body?.html?.includes(includes)), `No PATCH of ${iri} with "${includes}": ${JSON.stringify(t.rehearsal.writes)}`)
}

function base64(update) {
  return Buffer.from(update).toString('base64')
}

function realtimeSent(t, event) {
  return t.rehearsal.realtime.filter(body => body?.event === event)
}

function yjsSent(t, iri) {
  return realtimeSent(t, 'yjs:html').filter(body => body.iri === iri)
}

function isStateCreate(write) {
  return write.method === 'POST' && write.path.includes('/_/collaboration_states')
}

function contentWrites(t) {
  return t.rehearsal.writes.filter(write => !isStateCreate(write))
}

function stateCreated(t) {
  return eventually(() => t.rehearsal.writes.find(isStateCreate), `The Yjs state was never created: ${JSON.stringify(t.rehearsal.writes)}`)
}

async function peerDocument(t, iri) {
  const { member: [stored] } = await t.api.get(`/_/collaboration_states?component=${encodeURIComponent(iri)}&field=html`)
  assert(stored, `No Yjs state is stored for ${iri}`)
  const doc = new Y.Doc()
  doc.clientID = 1
  Y.applyUpdate(doc, Buffer.from(stored.state, 'base64'))
  return doc
}

function firstText(doc) {
  return doc.getXmlFragment('default').get(0).get(0)
}

test.describe('co-editing', () => {
  test('51. hiding the tab sends idle presence, and a peer going idle is dimmed in the header and loses their outline', async ({ cwa: t }) => {
    const { page, seed } = t
    await openEditMode(t)
    const viewing = await presenceSent(t, data => data.state === 'viewing' && data.page === seed.iris.pageA, 'No viewing presence was sent for the page')
    await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')

    const peer = peerPresence(t, { key: '1', name: 'Pat Peer', page: seed.iris.pageA })
    const editing = { v: 1, page: seed.iris.pageA, state: 'editing', component: seed.iris.pageAOther, componentPosition: seed.positions.aOther }
    t.publish({ ...peer, data: editing })
    const outline = page.getByTestId('peer-outline')
    await eventually(async () => (await outline.count()) === 1, `There are ${await outline.count()} outlines`)
    const avatar = page.getByTestId('presence-indicator').getByTestId('presence-avatar')
    await eventually(async () => (await avatar.allInnerTexts()).join() === 'PP', `The avatars are ${JSON.stringify(await avatar.allInnerTexts())}`)
    assert(await avatar.getAttribute('data-idle') === null, 'The editing peer is shown as idle')
    assert(await avatar.evaluate(el => getComputedStyle(el).opacity) === '1', 'The editing peer is dimmed')

    t.publish({ ...peer, data: { ...editing, state: 'idle' } })
    await eventually(async () => await avatar.getAttribute('data-idle') === 'true', 'The idle peer is not marked idle')
    assert(await avatar.evaluate(el => getComputedStyle(el).opacity) === '0.5', `The idle peer has opacity ${await avatar.evaluate(el => getComputedStyle(el).opacity)}`)
    await eventually(async () => (await outline.count()) === 0, 'The idle peer is still outlined')
    await page.getByTestId('presence-indicator').click()
    const row = page.getByTestId('presence-list').getByTestId('presence-row')
    await eventually(async () => (await row.innerText()).includes('Idle'), `The row says "${await row.innerText()}"`)
    await page.keyboard.press('Escape')

    const sentBeforeHiding = t.rehearsal.realtime.length
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const idle = await eventually(() => t.rehearsal.realtime.slice(sentBeforeHiding).find(body => body?.event === 'presence' && body.data?.state === 'idle'), `No idle presence was sent: ${JSON.stringify(t.rehearsal.realtime.slice(sentBeforeHiding))}`)
    assert(idle.clientId === viewing.clientId, `The idle presence came from ${idle.clientId}`)
    assert(idle.data.page === seed.iris.pageA, `The idle presence is for ${idle.data.page}`)
  })

  test('52. a presence from another window signed in as you shows as You (other window) with its device, not as another editor', async ({ cwa: t }) => {
    const { page, seed } = t
    const me = await t.api.get('/me')
    await openEditMode(t)
    await presenceSent(t, data => data.page === seed.iris.pageA, 'No presence was sent for the page')
    await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')

    const otherWindow = peerPresence(t, { key: '9', name: 'admin', page: seed.iris.pageA })
    t.publish({ ...otherWindow, user: { id: me['@id'], name: 'admin' }, data: { v: 1, page: seed.iris.pageA, state: 'viewing', device: 'Firefox on Windows' } })

    const indicator = page.getByTestId('presence-indicator')
    const avatar = indicator.getByTestId('presence-avatar')
    await eventually(async () => (await avatar.allInnerTexts()).join() === 'You', `The avatars are ${JSON.stringify(await avatar.allInnerTexts())}`)
    assert(await avatar.getAttribute('title') === 'You (other window)', `The avatar is titled "${await avatar.getAttribute('title')}"`)
    assert(await avatar.evaluate(el => getComputedStyle(el).backgroundColor) === 'rgb(168, 162, 158)', `The avatar is ${await avatar.evaluate(el => getComputedStyle(el).backgroundColor)}`)
    assert(await indicator.getAttribute('aria-label') === 'You (other window) on this page. Show editors', `The indicator is labelled "${await indicator.getAttribute('aria-label')}"`)
    assert(await indicator.getByTestId('presence-elsewhere').count() === 0, 'Your other window is counted as an editor elsewhere')

    await indicator.click()
    const rows = page.getByTestId('presence-list').getByTestId('presence-row')
    await eventually(async () => (await rows.count()) === 1, `The list has ${await rows.count()} rows`)
    const row = await rows.innerText()
    assert(row.includes('You (other window)') && row.includes('Firefox on Windows') && row.includes('This page'), `The row is "${row}"`)
    assert(!row.includes('admin'), `The row names you as another editor: "${row}"`)
  })

  test('53. TipTap co-edits over Yjs: a peer\'s update shows in place with their cursor and name, and typing here is sent to them and saved by this window', async ({ cwa: t }) => {
    const { page, seed, settle } = t
    const live = (await t.api.create('/component/html_contents', { html: '<p>Co-edited live text</p>', publishedAt: 'now' }))['@id']
    const position = (await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: live }))['@id']
    await openEditMode(t)
    await editorParagraph(page, 'Co-edited live text').waitFor()
    await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')
    await select(page, 'Co-edited live text')
    await stateCreated(t)
    await eventually(() => yjsSent(t, live).length > 0, 'The editor never joined over Yjs')

    const peer = peerPresence(t, { key: '1', name: 'Pat Peer', page: seed.iris.pageA })
    t.publish({ ...peer, data: { v: 1, page: seed.iris.pageA, state: 'editing', component: live, componentPosition: position, field: 'html' } })
    await eventually(async () => (await page.getByTestId('presence-avatar').count()) === 1, 'The peer never showed in the header')
    const peerDoc = await peerDocument(t, live)
    const stored = Y.encodeStateVector(peerDoc)
    const text = firstText(peerDoc)
    text.insert(0, 'Peer: ')
    t.publish(realtimeEvent(t, { key: '1', name: 'Pat Peer', event: 'yjs:html', iri: live, data: {
      id: peerDoc.clientID,
      sv: base64(Y.encodeStateVector(peerDoc)),
      ds: 0,
      update: base64(Y.encodeStateAsUpdate(peerDoc, stored)),
      cursor: { anchor: Y.createRelativePositionFromTypeIndex(text, 1), head: Y.createRelativePositionFromTypeIndex(text, 5) },
    } }))

    await eventually(async () => (await editorTexts(page)).includes('Peer: Co-edited live text'), 'The peer\'s update never showed')
    const cursor = page.locator('.ProseMirror [data-remote-cursor]')
    await eventually(async () => (await cursor.count()) === 1, `There are ${await cursor.count()} remote cursors`)
    assert(await cursor.textContent() === 'Pat Peer', `The cursor is labelled "${await cursor.textContent()}"`)
    const highlighted = page.locator('.ProseMirror [data-remote-selection]')
    assert(await highlighted.innerText() === 'eer:', `The peer's selection covers "${await highlighted.innerText()}"`)
    await settle()
    const htmlWrites = () => t.rehearsal.writes.filter(w => w.method === 'PATCH' && w.body && 'html' in w.body)
    assert(htmlWrites().length === 0, `The peer's typing was saved by this window: ${JSON.stringify(htmlWrites())}`)

    const sentBeforeTyping = yjsSent(t, live).length
    await placeCaret(page, 'Co-edited live text', 'end')
    await eventually(async () => await caretOffset(page, 'Co-edited live text') === 'Peer: Co-edited live text'.length, 'The caret is not at the end of the text')
    await page.keyboard.type(' and mine')
    await htmlWrite(t, live, 'Peer: Co-edited live text and mine')
    await eventually(() => {
      yjsSent(t, live).slice(sentBeforeTyping).forEach(body => body.data.update && Y.applyUpdate(peerDoc, Buffer.from(body.data.update, 'base64')))
      return firstText(peerDoc).toString() === 'Peer: Co-edited live text and mine'
    }, `The typing never reached the peer: "${firstText(peerDoc).toString()}"`)
    await settle()
    const stateWrites = t.rehearsal.writes.filter(w => w.method === 'PATCH' && w.path.includes('/_/collaboration_states'))
    assert(stateWrites.length === 0, `The window that does not save for everyone wrote the state: ${JSON.stringify(stateWrites)}`)
  })

  test('54. moving the caret in TipTap sends it inside coalesced Yjs events, the last ending at the caret', async ({ cwa: t }) => {
    const { page, seed, settle } = t
    await openEditMode(t)
    await select(page, texts.pageAOther)
    await stateCreated(t)
    await placeCaret(page, texts.pageAOther, 'start')
    await eventually(async () => await caretOffset(page, texts.pageAOther) === 0, 'The caret is not at the start of the text')
    const doc = await peerDocument(t, seed.iris.pageAOther)
    const caretOf = body => body.data?.cursor && Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(body.data.cursor.head), doc)?.index
    await eventually(() => yjsSent(t, seed.iris.pageAOther).some(body => caretOf(body) === 0), `The caret at the start was never sent: ${JSON.stringify(yjsSent(t, seed.iris.pageAOther).map(body => body.data.cursor))}`)
    await settle()

    const before = yjsSent(t, seed.iris.pageAOther).length
    const posted = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/_/realtime') && request.postDataJSON()?.event === 'yjs:html') {
        posted.push(request)
      }
    })
    const moves = 12
    for (let i = 0; i < moves; i++) {
      await page.keyboard.press('ArrowRight')
    }
    assert(await caretOffset(page, texts.pageAOther) === moves, `The caret is at ${await caretOffset(page, texts.pageAOther)}`)
    const last = await eventually(() => yjsSent(t, seed.iris.pageAOther).slice(before).find(body => caretOf(body) === moves), `The final caret was never sent: ${JSON.stringify(yjsSent(t, seed.iris.pageAOther).slice(before).map(body => body.data.cursor))}`)
    await settle()
    const sent = yjsSent(t, seed.iris.pageAOther).slice(before)
    assert(sent.length < moves, `${sent.length} Yjs events were sent for ${moves} moves`)
    const starts = posted.map(request => request.timing().startTime)
    const gaps = starts.slice(1).map((start, i) => start - starts[i])
    assert(gaps.every(gap => gap >= 115), `The Yjs events were sent ${JSON.stringify(gaps)}ms apart`)
    assert(sent.at(-1) === last, `The last event sent is ${JSON.stringify(sent.at(-1))}`)
    assert(caretOf(last) === moves && Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(last.data.cursor.anchor), doc)?.index === moves, `Sent ${JSON.stringify(last.data.cursor)}`)
    assert(realtimeSent(t, 'selection').length === 0, 'A selection event was sent')
    assert(contentWrites(t).length === 0, `Something was written: ${JSON.stringify(contentWrites(t))}`)
  })
})

test.describe('resource stack', () => {
  test('55. right-clicking a component, the innermost box\'s corner sits on the pointer at the centre, the right edge and above the bottom edge, and at the bottom edge the panel shifts to stay 8px inside', async ({ cwa: t }) => {
    const { page } = t
    await page.setViewportSize({ width: 1280, height: 900 })
    await openEditMode(t)
    const component = await selectableText(page, texts.source)

    async function openAt(x, y) {
      await component.evaluate((el, [clientX, clientY]) => el.dispatchEvent(new MouseEvent('contextmenu', { clientX, clientY, button: 2, bubbles: true, cancelable: true })), [x, y])
      const panel = page.getByTestId('resource-stack')
      await eventually(async () => await panel.count() === 1 && await panel.evaluate(el => el.style.visibility !== 'hidden'), `The stack did not show at ${x}, ${y}`)
      await panel.evaluate(el => Promise.all([el, el.parentElement].flatMap(element => element.getAnimations()).map(animation => animation.finished)))
      const boxes = await panel.evaluate((el) => {
        const inner = el.querySelector('[data-stack-innermost]').getBoundingClientRect()
        const outer = el.getBoundingClientRect()
        return { inner: { left: inner.left, top: inner.top, right: inner.right, bottom: inner.bottom }, panel: { left: outer.left, top: outer.top, right: outer.right, bottom: outer.bottom } }
      })
      await page.keyboard.press('Escape')
      await eventually(async () => await panel.count() === 0, 'The stack did not close on Escape')
      return boxes
    }
    const near = (a, b) => Math.abs(a - b) <= 1

    const centre = await openAt(640, 450)
    assert(near(centre.inner.left, 640) && near(centre.inner.top, 450), `At the centre the innermost box's top-left is ${JSON.stringify(centre.inner)}, not on the pointer`)

    const right = await openAt(1220, 450)
    assert(near(right.inner.right, 1220) && near(right.inner.top, 450), `60px from the right edge the innermost box's top-right is ${JSON.stringify(right.inner)}, not on the pointer`)
    assert(right.panel.right <= 1272, `60px from the right edge the panel ends at ${right.panel.right}`)

    const below = centre.panel.bottom - centre.inner.bottom
    const lowY = Math.round(892 - below - (centre.inner.bottom - centre.inner.top) / 2)
    const low = await openAt(640, lowY)
    assert(near(low.inner.left, 640) && near(low.inner.bottom, lowY), `At ${lowY}, where only a bottom corner fits, the innermost box's bottom-left is ${JSON.stringify(low.inner)}, not on the pointer`)

    const bottom = await openAt(640, 840)
    assert(near(bottom.inner.left, 640), `60px from the bottom the innermost box's left is ${bottom.inner.left}, not at the pointer`)
    assert(bottom.inner.bottom <= 840 + 1, `60px from the bottom the innermost box ends at ${bottom.inner.bottom}, below the pointer`)
    assert(bottom.panel.bottom <= 892 + 1 && bottom.panel.bottom >= 892 - 1, `60px from the bottom the panel ends at ${bottom.panel.bottom}, not 8px inside the window`)
  })
})

test.describe('in-page editing', () => {
  test('56. on a phone a long press on a component opens the resource stack as a bottom sheet, and a swipe down on its handle shuts it', async ({ cwa: t }) => {
    const { page } = t
    await page.setViewportSize({ width: 390, height: 844 })
    await openEditMode(t)
    const component = await selectableText(page, texts.source)

    await component.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect()
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: left + width / 2, clientY: top + height / 2, bubbles: true, cancelable: true }))
    })
    const sheet = page.getByTestId('resource-stack')
    await eventually(async () => await sheet.count() === 1 && await sheet.getAttribute('aria-modal') === 'true', 'The long press never opened the stack as a sheet')
    await sheet.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)))
    const box = await sheet.boundingBox()
    assert(Math.abs(box.y + box.height - 844) <= 1 && box.width >= 389, `The sheet is not along the bottom edge: ${JSON.stringify(box)}`)

    const grip = await page.getByTestId('resource-stack-grip').boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 300, { steps: 4 })
    await page.mouse.up()
    await eventually(async () => await sheet.count() === 0, 'A swipe down did not shut the sheet')
  })

  test('57. a title is edited where it sits on the page: Enter saves it, and while a save has failed Escape opens the bar status on Retry, which saves it', async ({ cwa: t }) => {
    const { page, seed } = t
    const title = (await t.api.create('/component/titles', { title: 'Title on the page' }))['@id']
    await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: title })
    await openEditMode(t)

    const shown = page.getByTestId('inline-edit-value').filter({ hasText: 'Title on the page' })
    await shown.click()
    const input = page.getByTestId('inline-edit-editor')
    await input.press('End')
    await input.fill('Title edited on the page')
    await input.press('Enter')

    await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.startsWith(title) && w.body?.title === 'Title edited on the page'), `No PATCH of the title: ${JSON.stringify(t.rehearsal.writes)}`)
    await page.getByTestId('inline-edit-value').filter({ hasText: 'Title edited on the page' }).waitFor()
    await t.settle()

    t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 500/)
    let refused = false
    await page.route(url => url.pathname.includes('/component/titles/'), (route) => {
      if (refused || route.request().method() !== 'PATCH') {
        return route.fallback()
      }
      refused = true
      return route.fulfill({ status: 500, contentType: 'application/ld+json', body: '{}' })
    })
    await page.getByTestId('inline-edit-value').filter({ hasText: 'Title edited on the page' }).click()
    await input.fill('Title that will not save')
    await input.press('Enter')
    const status = page.getByTestId('bar-summary')
    await eventually(async () => await status.getAttribute('data-state') === 'error', 'The bar status never showed the failed save')

    await page.getByTestId('inline-edit-value').filter({ hasText: 'Title that will not save' }).click()
    expect(await input.getAttribute('aria-invalid')).toBe('true')
    await input.press('Escape')
    const retry = page.getByTestId('bar-summary-popover').getByRole('button', { name: 'Retry' })
    await eventually(() => retry.evaluate(el => document.activeElement === el), 'Escape from the failed editor did not open the bar status on Retry')
    expect(await page.getByTestId('bar-summary-popover').getAttribute('aria-label')).toBe('Title: not saved')

    await page.keyboard.press('Enter')
    await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.body?.title === 'Title that will not save'), `Retry sent no PATCH: ${JSON.stringify(t.rehearsal.writes)}`)
    await eventually(async () => await status.getAttribute('data-state') !== 'error' && await page.getByTestId('bar-summary-popover').count() === 0, 'Retry did not clear the failed save')
    expect(await page.getByTestId('inline-edit-value').filter({ hasText: 'Title that will not save' }).getAttribute('aria-invalid')).toBeNull()
  })

  test('58. the Content tab\'s Edit on page focuses the rich-text editor on the page, and Escape there returns to the button', async ({ cwa: t }) => {
    const { page } = t
    await openEditMode(t)
    await select(page, texts.source)

    const button = page.getByTestId('inline-handoff-edit')
    await eventually(async () => (await button.textContent()).trim() === 'Edit on page', 'The Content tab never offered Edit on page')
    await button.click()
    await eventually(() => page.evaluate(() => document.activeElement?.classList.contains('ProseMirror')), 'Edit on page did not focus the editor')

    await page.keyboard.press('Escape')
    await eventually(() => button.evaluate(el => document.activeElement === el), 'Escape did not return to Edit on page')
  })

  test('59. Link in the rich-text editor opens the link popover, and Enter links the selected words', async ({ cwa: t }) => {
    const { page, settle } = t
    await openEditMode(t)
    await select(page, texts.source)

    await placeCaret(page, texts.source, 'start')
    await page.keyboard.press('Shift+End')
    await page.getByRole('button', { name: 'Link', exact: true }).click()
    const popover = page.getByTestId('link-popover')
    await popover.waitFor()
    const url = popover.getByRole('textbox', { name: 'URL' })
    await eventually(() => url.evaluate(el => document.activeElement === el), 'The URL field was not focused')
    await url.fill('/kitchens')
    await url.press('Enter')

    await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.body?.html?.includes('href="/kitchens"')), `No PATCH with the link: ${JSON.stringify(t.rehearsal.writes)}`)
    assert(await popover.count() === 0, 'The popover stayed open after Enter')
    await settle()
  })

  test('60. empty placeholders show only in edit mode: a draft-only position shows nothing to an admin who is not editing, and its draft once editing', async ({ cwa: t }) => {
    const { page, seed, settle } = t
    const draft = (await t.api.create('/component/html_contents', { html: '<p>Draft only text</p>' }))['@id']
    await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: draft })

    await page.goto(`${t.base}${seed.paths.home}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
    await page.getByText(texts.source, { exact: true }).first().waitFor()
    await settle()
    assert(await page.getByTestId('edit-placeholder').count() === 0, 'An admin who is not editing sees a placeholder')
    assert(await page.getByText('Draft only text').count() === 0, 'An admin who is not editing sees the draft')

    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
    await page.getByText('Draft only text').first().waitFor()
    const placeholder = page.getByRole('group', { name: 'Empty group' }).first()
    await placeholder.waitFor()
    assert((await placeholder.evaluate((element) => {
      const shown = element.cloneNode(true)
      shown.querySelectorAll('.cwa\\:sr-only').forEach(hidden => hidden.remove())
      return shown.textContent
    })).trim() === '', 'The empty group shows text')
    assert(await page.getByTestId('edit-placeholder-tooltip').count() === 0, 'The empty group shows its explanation before the + is hovered')
    await placeholder.getByRole('button', { name: 'Add a component to this group' }).hover()
    await page.getByTestId('edit-placeholder-tooltip').filter({ hasText: 'Visitors see nothing here' }).waitFor()
  })
})

test('61. outside edit mode the header\'s Edit button and menu sit on the header bar\'s centre below the page-type strip, level with the page settings button', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`${base}${seed.paths.home}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
    await settle()
    const centres = await page.evaluate(() => {
      const middle = (element) => {
        const box = element.getBoundingClientRect()
        return box.top + box.height / 2
      }
      const menu = [...document.querySelectorAll('button')].find(button => button.querySelector('.cwa\\:sr-only')?.textContent === 'Menu')
      const header = menu.closest('.cwa\\:fixed')
      const box = header.getBoundingClientRect()
      return {
        bar: (() => {
          const style = getComputedStyle(header)
          const [top, bottom, border] = [style.paddingTop, style.paddingBottom, style.borderBottomWidth].map(Number.parseFloat)
          return box.top + top + (box.height - top - bottom - border) / 2
        })(),
        menu: middle(menu.querySelector('svg')),
        edit: middle([...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Edit')),
        settings: middle(document.querySelector('[data-testid="page-settings"]')),
      }
    })
    for (const name of ['menu', 'edit', 'settings']) {
      assert(Math.abs(centres[name] - centres.bar) < 0.5, `At ${width}px the ${name} is centred at ${centres[name]}, the bar at ${centres.bar}`)
    }
  }
})

const listTotals = { pages: 1042, blog_article_datas: 30, nested_page_datas: 12, routes: 0, layouts: 2, users: 3 }

async function answerDashboardTotals({ page, base }) {
  await page.route(url => url.search === '?perPage=1' && url.pathname.split('/').at(-1) in listTotals, (route) => {
    const totalItems = listTotals[new URL(route.request().url()).pathname.split('/').at(-1)]
    return route.fulfill({ contentType: 'application/ld+json', body: JSON.stringify({ member: [], totalItems }), headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } })
  })
}

async function answerNoAssistants(t) {
  t.allowConsoleErrors(notFoundResource)
  await answerTwoFactor(t, () => [404, { title: 'An error occurred', status: 404, detail: 'Not Found' }])
  return answerAssistants(t, () => [200, { endpoint: 'https://site.example/_api/mcp', csrfToken: 'list', connections: [], allowedHosts: [] }])
}

async function answerDashboard(t, missingFiles = []) {
  const { page, base } = t
  await answerDashboardTotals(t)
  await page.route('**/_/uploadable_health', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ generatedAt: '2026-12-01T10:00:00.000000+00:00', orphanedFiles: [], missingFiles }), headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } }))
}

test('62. with collaborative editing unavailable the header shows one icon: on a phone left of Edit, which is flush with the right edge, and clear of the page settings button and the menu on the left, and on a wide admin page without moving the top bar, whose links stay centred on the header; a click explains it', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  await answerDashboard(t)
  t.allowConsoleErrors(/^Failed to load resource: net::ERR_FAILED/)
  await page.route(`**${mercurePath}**`, route => route.abort())
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`${base}${seed.paths.home}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
    const info = page.getByTestId('presence-unavailable').getByTestId('field-info')
    await info.waitFor()
    await settle()
    const boxes = await page.evaluate(() => {
      const box = (element) => {
        const { left, right } = element.getBoundingClientRect()
        return { left, right }
      }
      const menu = [...document.querySelectorAll('button')].find(button => button.querySelector('.cwa\\:sr-only')?.textContent === 'Menu')
      return {
        edit: box([...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Edit')),
        status: box(document.querySelector('[data-testid="presence-unavailable"]')),
        settings: box(document.querySelector('[data-testid="page-settings"]')),
        menu: box(menu.querySelector('svg')),
      }
    })
    const order = ['menu', 'settings', 'status', 'edit']
    for (let index = 1; index < order.length; index++) {
      const [before, after] = [order[index - 1], order[index]]
      assert(boxes[before].right <= boxes[after].left, `At ${width}px the ${before} (${boxes[before].left}–${boxes[before].right}) overlaps the ${after} (${boxes[after].left}–${boxes[after].right})`)
    }
    assert(boxes.menu.left >= 0, `At ${width}px the menu starts at ${boxes.menu.left}`)
    assert(Math.abs(boxes.edit.right - width) < 0.5, `At ${width}px Edit ends at ${boxes.edit.right}, not the right edge`)
    assert(await info.getAttribute('aria-label') === 'About Collaborative editing unavailable', 'The icon is named for the status')
    assert(boxes.status.right - boxes.status.left <= 44, `At ${width}px the status is ${boxes.status.right - boxes.status.left}px wide`)
    await info.click()
    await page.getByTestId('field-info-popover').getByText('You can keep editing').waitFor()
    await page.keyboard.press('Escape')
    await page.getByTestId('field-info-popover').waitFor({ state: 'detached' })
  }
  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`${base}${seed.paths.home}`)
    await page.getByTestId('presence-unavailable').getByTestId('field-info').waitFor()
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
    await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor()
    await page.getByTestId('presence-unavailable').getByTestId('field-info').waitFor()
    await settle()
    const measure = () => page.evaluate(() => {
      const links = [...document.querySelectorAll('[data-testid="header-centre"] li')].filter(link => link.offsetParent).map(link => link.getBoundingClientRect())
      return { count: links.length, centre: (links[0].left + links.at(-1).right) / 2, middle: document.documentElement.clientWidth / 2, status: document.querySelector('[data-testid="presence-unavailable"]').getBoundingClientRect().width }
    })
    const shown = await measure()
    assert(shown.count >= 6, `At ${width}px the top bar shows ${shown.count} links`)
    assert(shown.status > 0 && shown.status <= 44, `At ${width}px the status is ${shown.status}px wide`)
    assert(Math.abs(shown.centre - shown.middle) <= 1, `At ${width}px the top bar is centred at ${shown.centre}, the header at ${shown.middle}`)
    await page.evaluate(() => document.querySelector('[data-testid="presence-unavailable"]').style.setProperty('display', 'none'))
    const without = await measure()
    assert(without.centre === shown.centre, `At ${width}px the status moves the top bar from ${without.centre} to ${shown.centre}`)
  }
})

test('63. the header\'s Edit or Done button and the page settings button or path selector share one centre, at 1280 and 390, and one height at 1280 (on a phone Edit and Done fill the bar\'s height, flush with its edge), with a fine or a coarse pointer, while collaborative editing is unavailable, and the manager bar\'s tabs and their group are exactly as tall as its CTA buttons and the controls in its panel; with nothing selected the prompt to select a component is centred on the window from 640px, and on a phone is at the left, clear of Done', async ({ cwa: t }) => {
  const { page, base, seed } = t
  const cookies = await page.context().cookies()
  for (const hasTouch of [false, true]) {
    for (const width of [1280, 390]) {
      const context = await page.context().browser().newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 800 }, hasTouch })
      await context.addCookies(cookies)
      const tab = await context.newPage()
      await tab.route(`**${mercurePath}**`, route => route.abort())
      const settle = async () => {
        await tab.waitForLoadState('networkidle')
      }
      const measure = async (testId) => {
        const boxes = await tab.evaluate((id) => {
          const box = (element) => {
            const { top, height } = element.getBoundingClientRect()
            return { height, centre: top + height / 2 }
          }
          return {
            coarse: matchMedia('(pointer: coarse)').matches,
            cta: box([...document.querySelectorAll('button')].find(button => ['Edit', 'Done'].includes(button.textContent.trim()))),
            beside: box(document.querySelector(`[data-testid="${id}"]`)),
          }
        }, testId)
        assert(boxes.coarse === hasTouch, `The pointer is ${boxes.coarse ? 'coarse' : 'fine'}`)
        const where = `At ${width}px with a ${hasTouch ? 'coarse' : 'fine'} pointer, the CTA and ${testId}`
        assert(width < 640 ? boxes.cta.height > boxes.beside.height : Math.abs(boxes.cta.height - boxes.beside.height) <= 1, `${where} are ${boxes.cta.height}px and ${boxes.beside.height}px tall`)
        assert(Math.abs(boxes.cta.centre - boxes.beside.centre) <= 1, `${where} are centred at ${boxes.cta.centre} and ${boxes.beside.centre}`)
      }
      await tab.goto(`${base}${seed.paths.home}`)
      await tab.getByRole('button', { name: 'Edit', exact: true }).waitFor()
      await tab.getByTestId('presence-unavailable').waitFor()
      await settle()
      await measure('page-settings')
      await tab.getByRole('button', { name: 'Edit', exact: true }).click()
      await tab.getByRole('button', { name: 'Done', exact: true }).waitFor()
      await tab.getByTestId('select-prompt').waitFor()
      for (const promptWidth of [width === 1280 ? 640 : 320, width]) {
        await tab.setViewportSize({ width: promptWidth, height: 800 })
        const prompt = await tab.evaluate(() => {
          const box = element => element.getBoundingClientRect()
          const { left, right } = box(document.querySelector('[data-testid="select-prompt"]'))
          const done = box([...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Done'))
          return { left, right, done: { left: done.left, right: done.right }, window: document.documentElement.clientWidth }
        })
        const where = `At ${promptWidth}px the prompt to select a component runs from ${prompt.left} to ${prompt.right}`
        if (promptWidth >= 640) {
          assert(Math.abs((prompt.left + prompt.right) / 2 - prompt.window / 2) <= 1, `${where}, not centred on the ${prompt.window}px window`)
        }
        else {
          assert(prompt.left < 24 && prompt.right <= prompt.done.left && Math.abs(prompt.done.right - prompt.window) <= 1, `${where}, with Done from ${prompt.done.left} to ${prompt.done.right}`)
        }
      }
      await tab.getByText(texts.source, { exact: true }).first().click()
      await tab.getByTestId('path-selector').waitFor()
      await settle()
      await measure('path-selector')
      await tab.getByTestId('manager-pin').getByRole('button').first().waitFor()
      await settle()
      const bar = await tab.evaluate(() => {
        const height = element => element.getBoundingClientRect().height
        const pin = document.querySelector('[data-testid="manager-pin"]')
        const tablist = document.querySelector('[data-testid="manager-bar"] [role="tablist"]')
        const selected = tablist.querySelector('[role="tab"][aria-selected="true"]')
        const indicators = tablist.querySelectorAll('[data-testid="tab-indicator"]')
        const underline = indicators[0].getBoundingClientRect()
        const tabBox = selected.getBoundingClientRect()
        return {
          total: height(document.querySelector('[data-testid="manager-bar"]')),
          tabs: [...tablist.querySelectorAll('[role="tab"]')].map(height),
          indicators: indicators.length,
          underline: { bottom: underline.bottom, height: underline.height, offLeft: Math.abs(underline.left - tabBox.left), offWidth: Math.abs(underline.width - tabBox.width) },
          line: tablist.parentElement.getBoundingClientRect().bottom,
          clip: tablist.getBoundingClientRect().bottom,
          panel: [...document.querySelectorAll('[data-testid="manager-tab-panel"] :is(button, [role="combobox"], [data-testid="segmented"])')].filter(element => element.offsetParent && !element.closest('[data-testid="field-info"], [data-testid="segmented"] button, .cwa\\:sr-only')).map(element => ({ name: (element.getAttribute('aria-label') ?? element.textContent).trim().slice(0, 30), height: height(element) })),
          ctas: [...pin.querySelectorAll('button')].filter(button => button.offsetParent && /Publish|More|actions|⋮/i.test(`${button.textContent} ${button.getAttribute('aria-label') ?? ''}`)).map(button => ({ name: (button.getAttribute('aria-label') ?? button.textContent).trim(), height: height(button) })),
        }
      })
      const where = `At ${width}px with a ${hasTouch ? 'coarse' : 'fine'} pointer`
      assert(bar.ctas.length >= 1, `${where} the bar shows ${bar.ctas.map(cta => cta.name).join(', ') || 'no'} CTA buttons`)
      for (const cta of bar.ctas) {
        for (const height of bar.tabs) {
          assert(Math.abs(height - cta.height) <= 1, `${where} a tab is ${height}px tall and ${cta.name} ${cta.height}px`)
        }
        assert(!hasTouch || cta.height >= 44, `${where} ${cta.name} is ${cta.height}px tall, under the 44px hit size`)
      }
      assert(bar.panel.length >= 1, `${where} the bar's panel shows no controls`)
      for (const control of bar.panel) {
        assert(Math.abs(control.height - bar.ctas[0].height) <= 1, `${where} ${control.name} in the bar's panel is ${control.height}px tall and ${bar.ctas[0].name} ${bar.ctas[0].height}px`)
      }
      const rows = await tab.evaluate(controlRows, '[data-testid="manager-bar"]')
      assert(rows.problems.length === 0, `${where} the bar's rows differ: ${rows.problems.join('; ')}`)
      for (const height of bar.tabs) {
        assert(!hasTouch || height >= 44, `${where} a tab is ${height}px tall, under the 44px hit size`)
      }
      assert(bar.indicators === 1, `${where} the tab row has ${bar.indicators} indicators`)
      assert(bar.underline.height === 2 && bar.underline.offLeft <= 0.5 && bar.underline.offWidth <= 0.5, `${where} the tab indicator is not under the selected tab: ${JSON.stringify(bar.underline)}`)
      assert(Math.abs(bar.underline.bottom - bar.line) <= 0.5, `${where} the selected tab's underline ends at ${bar.underline.bottom}, not on the bar's line at ${bar.line}`)
      assert(bar.underline.bottom <= bar.clip + 0.5, `${where} the underline ends at ${bar.underline.bottom}, below the tab row it is clipped by at ${bar.clip}`)
      assert(bar.total === (hasTouch ? 112 : 100), `${where} the bar is ${bar.total}px tall`)
      await context.close()
    }
  }
})

test('64. by keyboard alone a rich-text component is reached with Tab, selected with Enter, its stack opened with Shift+F10, and F6 then the arrow keys reach its Publish tab', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)

  let reached = false
  for (let tabs = 0; tabs < 80 && !reached; tabs++) {
    await page.keyboard.press('Tab')
    reached = await page.evaluate(text => document.activeElement?.getAttribute('aria-label') === 'Body Text component' && !!document.activeElement.textContent?.includes(text), texts.source)
  }
  assert(reached, 'Tab never reached the Body Text component')

  await page.keyboard.press('Shift+F10')
  const stack = page.getByTestId('resource-stack')
  await stack.waitFor()
  await page.keyboard.press('Escape')
  await stack.waitFor({ state: 'detached' })
  await eventually(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Body Text component'), 'Focus did not come back to the component')

  await page.keyboard.press('Enter')
  await page.getByTestId('component-menu').waitFor()
  await page.getByRole('textbox', { name: 'Content, Body Text' }).filter({ hasText: texts.source }).waitFor()

  const tablist = page.getByRole('tablist', { name: 'Body Text settings' })
  await tablist.getByRole('tab', { selected: true }).waitFor()
  await page.keyboard.press('F6')
  await eventually(() => tablist.evaluate(el => el.contains(document.activeElement)), 'F6 did not move focus to the manager bar\'s tabs')
  for (let moves = 0; moves < 8 && (await page.evaluate(() => document.activeElement?.textContent?.trim())) !== 'Publish'; moves++) {
    await page.keyboard.press('ArrowRight')
  }
  const publish = tablist.getByRole('tab', { name: 'Publish', exact: true })
  await eventually(async () => (await publish.getAttribute('aria-selected')) === 'true', 'The arrow keys never selected Publish')
  assert(await page.getByRole('tabpanel', { name: 'Publish' }).count() === 1, 'The shown tab is not a tabpanel named Publish')

  await page.keyboard.press('Shift+F6')
  await eventually(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Body Text component'), 'Shift+F6 did not return to the component')
})

test('65. a shared component with unpublished changes offers Remove from here, Permanently delete draft and Move to Trash in one row with Cancel on its own side, focuses Remove from here, and Remove from here takes only this instance off the page (#461)', async ({ cwa: t }) => {
  const { page, settle } = t
  const draftText = 'Shared source component, unpublished'
  const draft = await t.api.patch(t.seed.iris.source, { html: `<p>${draftText}</p>` })
  t.api.track(draft['@id'])
  await openEditMode(t)
  await select(page, draftText)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = dialogWith(page, 'Delete this component?')
  await dialog.getByText('It is used in 2 places and has unpublished changes.').waitFor()
  const labels = await dialog.getByRole('button').allInnerTexts()
  assert(JSON.stringify(labels.map(label => label.trim())) === JSON.stringify(['Cancel', 'Remove from here', 'Permanently delete draft', 'Move to Trash']), `The choices are ${JSON.stringify(labels)}`)
  await dialog.getByText(/^Move to Trash takes the draft and the live version/).waitFor()
  await dialog.getByText('Deleting the draft can\'t be undone.').waitFor()
  await eventually(() => dialog.getByRole('button', { name: 'Remove from here', exact: true }).evaluate(el => el === document.activeElement), 'Remove from here is not focused')
  await dialog.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => undefined))))
  const boxes = await Promise.all(['Cancel', 'Remove from here', 'Permanently delete draft', 'Move to Trash'].map(name => dialog.getByRole('button', { name, exact: true }).boundingBox()))
  assert(new Set(boxes.map(box => Math.round(box.y))).size === 1, `The buttons are not in one row: ${JSON.stringify(boxes)}`)
  assert(boxes[1].x - (boxes[0].x + boxes[0].width) > boxes[2].x - (boxes[1].x + boxes[1].width), `Cancel is not on its own side: ${JSON.stringify(boxes)}`)
  await dialog.getByRole('button', { name: 'Remove from here', exact: true }).click()
  const del = await binned(t)
  assert(del === t.seed.positions.aSource, `moved ${del} to Trash`)
  await eventually(async () => (await page.getByText(draftText, { exact: true }).count()) === 0, 'The removed instance is still on the page')
  await settle()
  assert(removals(t).length === 1, `Removed ${JSON.stringify(removals(t))}`)
  assert(await t.api.status(t.seed.iris.source) === 200, 'The live component was deleted')
  assert(await t.api.status(draft['@id']) === 200, 'The draft was deleted')
})

test('66. at 390 wide the UI tab\'s row shows its fade and scrolls by keyboard, and focusing the Style select brings all of it into the row, with a fine or a coarse pointer', async ({ cwa: t }) => {
  const { page, base, seed } = t
  const cookies = await page.context().cookies()
  for (const hasTouch of [false, true]) {
    const context = await page.context().browser().newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, hasTouch })
    await context.addCookies(cookies)
    const tab = await context.newPage()
    await tab.route(`**${mercurePath}**`, route => route.abort())
    await tab.goto(`${base}${seed.paths.home}`)
    await tab.getByRole('button', { name: 'Edit', exact: true }).waitFor()
    await tab.waitForLoadState('networkidle')
    await tab.getByRole('button', { name: 'Edit', exact: true }).click()
    await tab.getByRole('button', { name: 'Done', exact: true }).waitFor()
    await tab.getByText(texts.source, { exact: true }).first().click()
    if (hasTouch) {
      await tab.getByRole('button', { name: 'Close Text', exact: true }).click()
    }
    await tab.getByRole('tab', { name: 'Styles', exact: true }).click()
    const style = tab.getByTestId('manager-tab-panel').getByRole('combobox', { name: 'Style', exact: true })
    await style.waitFor()
    await tab.waitForLoadState('networkidle')
    const fit = await style.evaluate((input) => {
      const field = input.parentElement
      let scroller = field.parentElement
      while (scroller && getComputedStyle(scroller).overflowX !== 'auto') {
        scroller = scroller.parentElement
      }
      const cue = { overflows: scroller.scrollWidth > scroller.clientWidth + 1, fade: scroller.parentElement.dataset.overflowEnd === 'true', tabindex: scroller.getAttribute('tabindex') }
      scroller.scrollLeft = 0
      input.focus()
      const box = field.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      return { ...cue, left: Math.round(box.left), right: Math.round(box.right), viewLeft: Math.round(view.left), viewRight: Math.round(view.right), page: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }
    })
    assert(!fit.overflows || (fit.fade && fit.tabindex === '0'), `With a ${hasTouch ? 'coarse' : 'fine'} pointer the row overflows with no fade or keyboard scroll: ${JSON.stringify(fit)}`)
    assert(fit.left >= fit.viewLeft - 1 && fit.right <= fit.viewRight + 1 && fit.right <= fit.page, `With a ${hasTouch ? 'coarse' : 'fine'} pointer the Style select is cut off: ${JSON.stringify(fit)}`)
    await context.close()
  }
})

test('68. in edit mode a layout link asks to edit the layout first; Cancel opens nothing and keeps the page selection; confirming clears it and only then opens a menu at the click point with Edit focused, which selects without asking again; in the layout a layout link opens the menu at once, and Visit follows a redirect and stays in edit mode', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  await select(page, texts.pageAOther)
  const box = await layoutLink(page, 'Second').boundingBox()
  const point = { x: box.x + 4, y: box.y + box.height / 2 }
  const menu = linkMenu(page)
  const confirm = dialogWith(page, 'Edit the shared layout?')

  await page.mouse.click(point.x, point.y)
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).waitFor()
  assert(!(await menu.count()), 'The link menu opened before the scope was confirmed')
  assert(!(await confirm.getByRole('button', { name: /Visit/ }).count()), 'The scope confirm offers Visit')
  assert(page.url() === `${base}${t.seed.paths.home}`, `The click navigated to ${page.url()}`)
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
  await waitForNoDialog(page, 'Cancel did not close the confirm')
  await settle()
  assert(!(await menu.count()), 'Cancel on the scope confirm opened the link menu')
  assert(await page.getByTestId('component-menu').isVisible(), 'Cancel on the scope confirm cleared the page selection')

  await page.mouse.click(point.x, point.y)
  await confirm.getByRole('button', { name: 'Edit layout', exact: true }).click()
  const edit = menu.getByTestId('link-menu-edit')
  await edit.waitFor()
  await page.getByTestId('component-menu').waitFor({ state: 'detached' }).catch(() => {
    throw new AssertionError('Switching to the layout kept the page component selected')
  })
  const rows = await menu.getByRole('menuitem').allInnerTexts()
  assert(rows.length === 2 && rows[0].startsWith('Edit ') && rows[1] === `Visit ${t.seed.paths.second}`, `The menu lists ${JSON.stringify(rows)}`)
  await eventually(() => edit.evaluate(el => el === document.activeElement), 'Edit is not focused')
  const menuBox = await settledBox(menu)
  assert(Math.abs(menuBox.x - point.x) <= 2 && menuBox.y >= point.y && menuBox.y - point.y <= 8, `The menu is at ${JSON.stringify(menuBox)}, not at the click point ${JSON.stringify(point)}`)
  assert(page.url() === `${base}${t.seed.paths.home}`, `The confirm navigated to ${page.url()}`)

  await page.keyboard.press('Enter')
  await page.getByTestId('component-menu').waitFor()
  await settle()
  assert(await dialogs(page).count() === 0, `Edit asked again: ${await dialogTexts(page)}`)
  assert(page.url() === `${base}${t.seed.paths.home}`, `Edit navigated to ${page.url()}`)

  await layoutLink(page, 'Redirect').click()
  await menu.getByTestId('link-menu-visit').click()
  await assertOnSecondPage(t)
  assert(!page.url().includes('cwa_force'), `The address kept cwa_force: ${page.url()}`)
  assert(await dialogs(page).count() === 0, `A dialog opened: ${await dialogTexts(page)}`)
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  await layoutLink(page, 'Home').click()
  await menu.getByTestId('link-menu-visit').click()
  await eventually(() => page.url() === `${base}${t.seed.paths.home}`, `Expected ${t.seed.paths.home}, at ${page.url()}`)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
})

test('69. in edit mode and clone mode a dashed outline fades in on the component under the pointer, never on the selected one', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await settle()
  const hoverOutline = page.getByTestId('hover-outline')
  const outlineOver = async (text) => {
    const target = page.getByText(text, { exact: true }).first()
    const box = await target.boundingBox()
    await page.mouse.move(box.x + 4, box.y + box.height / 2)
    const [rect] = await boxesOf(page, text)
    return eventually(async () => {
      const [drawn] = await hoverOutline.evaluateAll(els => els.map((el) => {
        const r = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return { top: r.top, left: r.left, width: r.width, height: r.height, opacity: Number(style.opacity), width_: Number.parseFloat(style.outlineWidth), line: style.outlineStyle, animation: style.animationName }
      }))
      return drawn && covers(drawn, rect) && drawn.opacity === 1 ? drawn : undefined
    }, `No outline was drawn over "${text}"`)
  }

  const cursorOver = text => page.getByText(text, { exact: true }).first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    return getComputedStyle(document.elementFromPoint(r.left + 4, r.top + r.height / 2)).cursor
  })

  const drawn = await outlineOver(texts.pageAOther)
  assert(drawn.width_ === 1, `The hover outline is ${drawn.width_}px, not 1px`)
  assert(drawn.line === 'dashed', `The hover outline is ${drawn.line}`)
  assert(drawn.animation === 'cwa-line-in', `The hover outline does not fade in (${drawn.animation})`)
  const outlinedCursor = await cursorOver(texts.pageAOther)
  assert(outlinedCursor === 'crosshair', `The cursor over the outlined component is ${outlinedCursor}`)

  await select(page, texts.pageAOther)
  const box = await page.getByText(texts.pageAOther, { exact: true }).boundingBox()
  await page.mouse.move(box.x + 6, box.y + box.height / 2)
  await settle()
  assert(await hoverOutline.count() === 0, 'The selected component has a hover outline too')

  await page.keyboard.press('Escape')
  await startClone(page)
  await outlineOver(texts.pageAOther)
  assert(await cursorOver(texts.pageAOther) === 'crosshair', 'The cursor over the outlined component in clone mode is not a crosshair')

  await page.keyboard.press('Escape')
  await page.getByTestId('clone-mode-bar').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  const otherBox = await page.getByText(texts.pageAOther, { exact: true }).first().boundingBox()
  await page.mouse.move(otherBox.x + 8, otherBox.y + otherBox.height / 2)
  await settle()
  const viewingCursor = await cursorOver(texts.pageAOther)
  assert(viewingCursor !== 'crosshair', 'The cursor is still a crosshair after leaving edit mode')
  assert(await page.locator('[data-cwa-hovered]').count() === 0, 'A component is still marked as hovered after leaving edit mode')
})

test('72. selecting another component paints no outline and lightens no part of the page outside the two components in any frame between them (#461)', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await select(page, texts.source)
  await settle()
  const [from] = await boxesOf(page, texts.source)
  const [to] = await boxesOf(page, texts.pageAOther)
  await page.evaluate(({ from, to }) => {
    const cutout = 8
    const within = (top, bottom, slack) => [from, to].some(box => top >= box.top - slack && bottom <= box.top + box.height + slack)
    const x = Math.round(Math.max(from.left, to.left) + Math.min(from.width, to.width) / 2)
    window.__paints = { frames: 0, stray: [] }
    const sample = () => {
      window.__paints.frames++
      for (const outline of document.querySelectorAll('[data-testid="focus-outline"], [data-testid="hover-outline"], [data-testid="shared-instance-outline"]')) {
        const r = outline.getBoundingClientRect()
        if (!within(r.top, r.bottom, 1)) {
          window.__paints.stray.push(`${outline.dataset.testid} at ${Math.round(r.top)}–${Math.round(r.bottom)}`)
        }
      }
      const canvas = document.querySelector('canvas.cwa\\:z-manager-focus')
      if (canvas?.width) {
        const alpha = canvas.getContext('2d').getImageData(x, 0, 1, canvas.height).data
        let start
        for (let y = 0; y <= canvas.height; y++) {
          const light = y < canvas.height && alpha[y * 4 + 3] === 0
          if (light && start === undefined) {
            start = y
          }
          if (!light && start !== undefined) {
            if (!within(start, y, cutout)) {
              window.__paints.stray.push(`page lightened at ${start}–${y}`)
            }
            start = undefined
          }
        }
      }
      if (window.__paints.frames < 45) {
        requestAnimationFrame(sample)
      }
    }
    requestAnimationFrame(sample)
  }, { from, to })
  await page.getByText(texts.pageAOther, { exact: true }).first().click()
  await eventually(() => page.evaluate(() => window.__paints.frames >= 45), 'Fewer than 45 frames were painted')
  const { stray } = await page.evaluate(() => window.__paints)
  assert(stray.length === 0, `Painted outside ${JSON.stringify(from)} and ${JSON.stringify(to)}: ${[...new Set(stray)].join(', ')}`)
  const outlines = await page.getByTestId('focus-outline').evaluateAll(els => els.map(el => el.getBoundingClientRect().top))
  assert(outlines.length === 1 && Math.abs(outlines[0] - to.top) <= 1, `The selection outline ended at ${JSON.stringify(outlines)}`)
})

test('155. confirming a switch of scope with nothing selected leaves no frame without a dialog or the dimming, even when scripts are slow to arrive (#654)', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await layoutLink(page, 'Second').click()
  await dialogWith(page, 'Edit the shared layout?').getByRole('button', { name: 'Edit layout', exact: true }).click()
  await linkMenu(page).getByTestId('link-menu-edit').waitFor()
  await page.keyboard.press('Escape')
  await linkMenu(page).waitFor({ state: 'detached' })
  await settle()
  assert(await page.locator('canvas.cwa\\:z-manager-focus').count() === 0, 'Something is selected before the page component is clicked')

  await page.route(url => url.pathname.includes('/_nuxt/'), async (route) => {
    await new Promise(resolve => setTimeout(resolve, 400))
    await route.continue()
  })
  await page.getByText(texts.pageAOther, { exact: true }).first().click()
  const confirm = page.getByRole('button', { name: 'Edit page', exact: true })
  await confirm.waitFor()
  await settle()

  await page.evaluate(() => {
    window.__dim = { frames: 0, undimmed: [] }
    const sample = () => {
      window.__dim.frames++
      const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]')
      const canvas = document.querySelector('canvas.cwa\\:z-manager-focus')
      const dimmed = !!canvas?.width && canvas.getContext('2d').getImageData(1, 1, 1, 1).data[3] > 0
      if (!dialog && !dimmed) {
        window.__dim.undimmed.push(window.__dim.frames)
      }
      if (window.__dim.frames < 90) {
        requestAnimationFrame(sample)
      }
    }
    requestAnimationFrame(sample)
  })
  await confirm.click()
  await eventually(() => page.evaluate(() => window.__dim.frames >= 90), 'Fewer than 90 frames were painted')
  const { undimmed } = await page.evaluate(() => window.__dim)
  assert(undimmed.length === 0, `The page was neither under the confirm nor dimmed in frames ${undimmed.join(', ')}`)
  await page.getByTestId('component-menu').waitFor()
  await page.unrouteAll({ behavior: 'wait' })
})

async function moveHandleOf(page, target) {
  const box = await target.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
  const handle = page.getByTestId('move-handle')
  return eventually(async () => {
    const [grip] = await handle.locator('> div').evaluateAll(els => els.map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, side: el.parentElement.dataset.side }
    }))
    return grip && Math.abs(grip.y - box.y - box.height / 2) < box.height / 2 + 40 && grip.x > box.x - 5 && grip.x < box.x + box.width + 40 ? grip : undefined
  }, 'The component under the pointer has no move handle')
}

async function grabHandle(page, target) {
  const grip = await moveHandleOf(page, target)
  await page.mouse.move(grip.x, grip.y, { steps: 8 })
  await page.getByTestId('move-handle-tooltip').getByText('Drag to reorder', { exact: true }).waitFor()
  await page.mouse.down()
  return grip
}

function orderWrites(t, group) {
  return t.rehearsal.writes.filter(w => w.method === 'PATCH' && w.path === `${group}/order`)
}

test('67. a component dragged by the handle that shows over it moves nothing until the drop, Escape cancels it, the drop PATCHes the group order once and Undo puts it back; a click on the handle selects, and a selected component has none', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await settle()
  const group = t.seed.iris.pageAGroup
  const other = page.getByText(texts.pageAOther, { exact: true }).first()
  const [sourceBox] = await boxesOf(page, texts.source)
  const [otherBox] = await boxesOf(page, texts.pageAOther)
  const line = page.getByTestId('move-drop-line')
  const dragToTop = async () => {
    await grabHandle(page, other)
    await page.mouse.move(sourceBox.left + 20, sourceBox.top + 2, { steps: 8 })
    await line.waitFor()
  }

  await dragToTop()
  assert(await line.count() === 1 && await line.getAttribute('data-direction') === 'horizontal', 'There is not one line across the page')
  assert(await page.getByTestId('drag-ghost').isVisible(), 'No ghost follows the pointer')
  const [sourceDuring] = await boxesOf(page, texts.source)
  const [otherDuring] = await boxesOf(page, texts.pageAOther)
  assert(sourceDuring.top === sourceBox.top && otherDuring.top === otherBox.top, 'The page moved before the drop')
  await page.keyboard.press('Escape')
  await line.waitFor({ state: 'detached' })
  await page.mouse.up()
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === true && orderWrites(t, group).length === 0, 'Escape did not cancel the drag')
  assert(await page.getByTestId('component-menu').count() === 0, 'Letting go after Escape selected something')

  await dragToTop()
  await page.mouse.up()
  await eventually(() => sourceAbove(page, texts.pageAOther).then(above => above === false), 'The drop did not move the component')
  await eventually(() => orderWrites(t, group).length === 1, 'No PATCH to the group order')
  assert(JSON.stringify(orderWrites(t, group)[0].body.componentPositions) === JSON.stringify([t.seed.positions.aOther, t.seed.positions.aSource]), `PATCHed ${JSON.stringify(orderWrites(t, group)[0].body)}`)
  await settle()
  assert(orderWrites(t, group).length === 1, 'The drop sent more than one order request')
  assert(await page.getByTestId('component-menu').count() === 0, 'The drop selected something')

  await page.getByText('Order changed', { exact: true }).first().waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await eventually(() => orderWrites(t, group).length === 2, 'Undo sent no order')
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === true, 'Undo did not put the component back')
  await page.reload()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  assert(await sourceAbove(page, texts.pageAOther) === true, 'The order Undo saved did not persist')

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await settle()
  const grip = await moveHandleOf(page, other)
  await page.mouse.click(grip.x, grip.y)
  await page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: texts.pageAOther }).waitFor()
  await other.hover()
  await settle()
  assert(await page.getByTestId('move-handle').count() === 0, 'The selected component has a move handle')
})

test('115. Undo after another admin changed the same group overwrites nothing and says so', async ({ cwa: t }) => {
  const { page, settle } = t
  const third = (await t.api.create('/component/titles', { title: 'Third in the group' }))['@id']
  const thirdPosition = (await t.api.create('/_/component_positions', { componentGroup: t.seed.iris.pageAGroup, component: third }))['@id']
  await openEditMode(t)
  await page.getByText('Third in the group', { exact: true }).waitFor()
  await settle()
  const [sourceBox] = await boxesOf(page, texts.source)
  await grabHandle(page, page.getByText(texts.pageAOther, { exact: true }).first())
  await page.mouse.move(sourceBox.left + 20, sourceBox.top + 2, { steps: 8 })
  await page.mouse.up()
  await eventually(() => orderWrites(t, t.seed.iris.pageAGroup).length === 1, 'No PATCH to the group order')
  await settle()
  const theirs = [thirdPosition, t.seed.positions.aOther, t.seed.positions.aSource]
  await t.api.patch(`${t.seed.iris.pageAGroup}/order`, { componentPositions: theirs })
  const sent = orderWrites(t, t.seed.iris.pageAGroup).length
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.getByText('Order not undone', { exact: true }).first().waitFor()
  await settle()
  assert(orderWrites(t, t.seed.iris.pageAGroup).length === sent, 'Undo overwrote the other admin\'s order')
  const tops = await Promise.all(['Third in the group', texts.pageAOther, texts.source].map(text => boxesOf(page, text).then(([box]) => box.top)))
  assert(tops[0] < tops[1] && tops[1] < tops[2], `The page does not show their order: ${tops}`)
})

test('116. while editing the layout a small link has its handle below it, reached without losing it, and drops beside another link at an upright line; while editing the page the links have none', async ({ cwa: t }) => {
  const { page, settle } = t
  await page.setViewportSize({ width: 1280, height: 800 })
  await openEditMode(t)
  await settle()
  await layoutLink(page, 'Second').hover()
  await page.getByTestId('hover-outline').waitFor()
  assert(await page.getByTestId('move-handle').count() === 0, 'A layout link has a handle while the page is being edited')

  await editLayoutLink(page, 'Home')
  await page.getByTestId('component-menu').waitFor()
  await settle()
  const grip = await grabHandle(page, layoutLink(page, 'Second'))
  assert(grip.side === 'below', `The handle is ${grip.side}`)
  const second = await layoutLink(page, 'Second').boundingBox()
  const third = await layoutLink(page, 'Third').boundingBox()
  await page.mouse.move(third.x + third.width - 2, third.y + third.height / 2, { steps: 8 })
  const line = page.getByTestId('move-drop-line')
  await line.waitFor()
  assert(await line.getAttribute('data-direction') === 'vertical', 'The line between links side by side is not upright')
  const ghost = await page.getByTestId('drag-ghost').boundingBox()
  assert(Math.abs(ghost.width - second.width) < 1 && Math.abs(ghost.height - second.height) < 1, `The ghost is ${JSON.stringify(ghost)}, the link ${JSON.stringify(second)}`)
  const ghostLink = page.getByTestId('drag-ghost').getByText('Second', { exact: true })
  assert(await ghostLink.evaluate(el => getComputedStyle(el).color) === await page.locator('header').getByText('Second', { exact: true }).first().evaluate(el => getComputedStyle(el).color), 'The ghost\'s text is another colour')
  await page.mouse.up()
  await eventually(() => orderWrites(t, t.seed.iris.topGroup).length === 1, 'No PATCH to the layout group\'s order')
  await settle()
  const labels = await page.locator('header').getByRole('link').allInnerTexts()
  assert(labels.map(label => label.trim()).filter(label => ['Home', 'Second', 'Redirect', 'Third'].includes(label)).join() === 'Home,Redirect,Third,Second', `The links read ${labels.join()}`)
  assert(new URL(page.url()).pathname === t.seed.paths.home, `The drop navigated to ${page.url()}`)
})

test('118. a quick flick from the handle inside a card drags it, and between cards side by side the drop line is upright', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await page.addStyleTag({ content: ':has(> [aria-label="Body Text component"]) { display: grid !important; grid-template-columns: 1fr 1fr; gap: 24px } [aria-label="Body Text component"] { min-height: 120px }' })
  await settle()
  const source = page.locator('[aria-label="Body Text component"]').filter({ hasText: texts.source })
  const other = page.locator('[aria-label="Body Text component"]').filter({ hasText: texts.pageAOther })
  const grip = await grabHandle(page, source)
  assert(grip.side === 'inside', `The handle is ${grip.side}`)
  const target = await other.boundingBox()
  await page.mouse.move(target.x + target.width * 0.8, target.y + target.height / 2)
  const line = page.getByTestId('move-drop-line')
  await line.waitFor()
  assert(await line.getAttribute('data-direction') === 'vertical', 'The line between cards side by side is not upright')
  await page.mouse.up()
  await eventually(() => orderWrites(t, t.seed.iris.pageAGroup).length === 1, 'No PATCH to the group order')
  await settle()
  assert((await other.boundingBox()).x < (await source.boundingBox()).x, 'The card did not move')
})

test('123. the ghost of a wide component is the component at its own size, under the pointer where it was picked up: nothing in it loads, runs or takes focus, it unchecks nothing and widens nothing, and the drop line shows over a ghost taller than the window', async ({ cwa: t }) => {
  const { page, settle } = t
  await page.setViewportSize({ width: 1280, height: 800 })
  const loads = []
  await page.route('**/drag-ghost-test/**', (route) => {
    const path = new URL(route.request().url()).pathname
    loads.push(path)
    const [contentType, body] = path.endsWith('.svg')
      ? ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#0a7d4f"/><circle cx="300" cy="150" r="100" fill="#f4c542"/></svg>']
      : ['text/html', '<body style="background:#222;color:#fff">Embedded player</body>']
    return route.fulfill({ contentType, body, headers: { 'cache-control': 'no-store' } })
  })
  await openEditMode(t)
  await page.addStyleTag({ content: '.ghost-test { width: 100vw; margin-inline: calc(50% - 50vw); padding: 40px; background: #123; color: #fff } @keyframes ghost-test { from { opacity: 0 } } .ghost-test h2 { animation: ghost-test 10ms both; font-size: 40px } .ghost-test div { display: flex; gap: 24px }' })
  await settle()
  const component = page.locator('[aria-label="Body Text component"]').filter({ hasText: texts.source }).first()
  await component.evaluate((el) => {
    window.__started = 0
    customElements.define('ghost-test', class extends HTMLElement {
      connectedCallback() {
        window.__started++
      }
    })
    el.classList.add('ghost-test')
    el.insertAdjacentHTML('beforeend', '<h2 id="ghost-title">Wide section</h2><div><img src="/drag-ghost-test/a.svg" width="300" height="150" alt=""><iframe src="/drag-ghost-test/embed.html" width="300" height="150"></iframe><ghost-test>Custom</ghost-test><label><input type="radio" name="ghost-size" checked>Small</label><label><input type="radio" name="ghost-size">Large</label></div>')
  })
  await settle()
  const before = { loads: loads.length, box: await component.boundingBox(), width: await page.evaluate(() => document.documentElement.scrollWidth), height: await page.evaluate(() => document.documentElement.scrollHeight) }
  assert(before.loads === 2 && before.box.width >= 1260, `The component is not set up: ${JSON.stringify(before)}`)

  const grip = await grabHandle(page, component)
  await page.mouse.move(grip.x - 60, grip.y + 300, { steps: 8 })
  const ghost = page.getByTestId('drag-ghost')
  const box = await ghost.boundingBox()
  for (const [side, expected] of Object.entries({ x: before.box.x - 60, y: before.box.y + 300, width: before.box.width, height: before.box.height })) {
    assert(Math.abs(box[side] - expected) < 1, `The ghost's ${side} is ${box[side]}, not ${expected}`)
  }
  await settle()
  const found = await page.evaluate(() => {
    const copy = document.querySelector('[data-testid="drag-ghost"]')
    copy.querySelector('input').focus()
    return {
      focused: copy.contains(document.activeElement),
      started: window.__started,
      titles: document.querySelectorAll('#ghost-title').length,
      titleOpacity: getComputedStyle(copy.querySelector('h2')).opacity,
      checked: [...document.querySelectorAll('.ghost-test input')].map(input => input.checked),
      picture: [...copy.querySelector('canvas').getContext('2d').getImageData(150, 75, 1, 1).data],
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    }
  })
  expect(found).toEqual({ focused: false, started: 1, titles: 1, titleOpacity: '1', checked: [true, false, true, false], picture: [244, 197, 66, 255], width: before.width, height: before.height })
  assert(loads.length === before.loads, `The ghost loaded ${loads.slice(before.loads)}`)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await ghost.waitFor({ state: 'detached' })

  await component.evaluate(el => el.style.setProperty('min-height', '1600px'))
  await page.mouse.move(5, 795)
  await component.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().bottom + window.scrollY - 400))
  await settle()
  await page.mouse.move(640, 200, { steps: 4 })
  const handle = await page.getByTestId('move-handle').locator('> div').boundingBox()
  const other = await page.getByText(texts.pageAOther, { exact: true }).first().boundingBox()
  await page.mouse.move(handle.x + 12, handle.y + 12, { steps: 4 })
  await page.mouse.down()
  await page.mouse.move(640, other.y + other.height - 1, { steps: 8 })
  await page.getByTestId('move-drop-line').waitFor()
  const [layers, height] = await page.evaluate(() => [['move-drop-line', 'drag-ghost'].map(id => Number(getComputedStyle(document.querySelector(`[data-testid="${id}"]`)).zIndex)), document.querySelector('[data-testid="drag-ghost"]').offsetHeight])
  assert(height >= 1600 && layers[0] > layers[1], `The ghost is ${height}px tall, the line and it are on ${layers}`)
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

test('117. a drag held near the bottom of the window scrolls the page to the rest of a long group', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await page.addStyleTag({ content: '[data-cwa-page-area] [aria-label="Body Text component"] { min-height: 70vh !important }' })
  await settle()
  const height = page.viewportSize().height
  await grabHandle(page, page.getByText(texts.source, { exact: true }).first())
  await page.mouse.move(400, height - 5, { steps: 8 })
  await eventually(() => page.evaluate(() => window.scrollY > 100), 'The page did not scroll')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await settle()
  const at = await page.evaluate(() => window.scrollY)
  await settle()
  assert(await page.evaluate(() => window.scrollY) === at, 'The page went on scrolling after the drag')
})

test('70. a title save that fails once another component is selected raises a toast, which hides while the title is selected again; Retry saves it, and after a second failure Show me selects it with the bar showing the error (#461)', async ({ cwa: t }) => {
  const { page, seed } = t
  const first = (await t.api.create('/component/titles', { title: 'First title' }))['@id']
  const second = (await t.api.create('/component/titles', { title: 'Second title' }))['@id']
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: first })
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: second })
  await openEditMode(t)

  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 500/)
  let refuse = false
  let held
  let release
  await page.route(url => url.pathname.startsWith(first), async (route) => {
    if (!refuse || route.request().method() !== 'PATCH') {
      return route.fallback()
    }
    refuse = false
    held = route.request().postDataJSON()
    await new Promise((resolve) => {
      release = resolve
    })
    return route.fulfill({ status: 500, contentType: 'application/ld+json', body: '{}' })
  })

  const status = page.getByTestId('bar-summary')
  async function failWhileSecondSelected(text) {
    refuse = true
    held = undefined
    await page.getByTestId('inline-edit-value').filter({ hasText: /^First title/ }).click()
    const editor = page.getByTestId('inline-edit-editor')
    await eventually(() => editor.evaluate(el => document.activeElement === el), 'The title editor was not focused')
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(text)
    await eventually(() => held?.title === text, 'The title PATCH was never held')
    await page.getByTestId('inline-edit-value').filter({ hasText: 'Second title' }).click()
    await page.getByTestId('inline-edit-editor').waitFor()
    release()
  }

  const toast = page.locator('[data-toast-id^="cwa-save-failed-"]')
  await failWhileSecondSelected('First title edited')
  await toast.waitFor()
  expect(await toast.getByTestId('toast-title').textContent()).toContain('Title wasn\'t saved')
  expect(await toast.getByTestId('toast-description').textContent()).toContain('Your last edit to Title wasn\'t saved.')
  expect((await toast.getByRole('button').allTextContents()).map(text => text.trim())).toEqual(expect.arrayContaining(['Show me', 'Retry', 'Reset']))
  assert(await status.getAttribute('data-state') !== 'error', 'The bar shows the failed save of a component it does not show')

  await page.getByTestId('inline-edit-value').filter({ hasText: /^First title/ }).click()
  await eventually(async () => await status.getAttribute('data-state') === 'error', 'Selecting the title did not show its failed save in the bar')
  await toast.waitFor({ state: 'detached' })
  await page.getByTestId('inline-edit-value').filter({ hasText: 'Second title' }).click()
  await toast.waitFor()

  await toast.getByRole('button', { name: 'Retry' }).click()
  await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.startsWith(first) && w.body?.title === 'First title edited'), `Retry sent no PATCH: ${JSON.stringify(t.rehearsal.writes)}`)
  await toast.waitFor({ state: 'detached' })
  await t.settle()
  assert(await toast.count() === 0, 'The toast came back after Retry saved the title')

  await failWhileSecondSelected('First title edited again')
  await toast.waitFor()
  await toast.getByRole('button', { name: 'Show me' }).click()
  await eventually(async () => await status.getAttribute('data-state') === 'error', 'Show me did not select the title with its failed save')
  await toast.waitFor({ state: 'detached' })
})

test('71. typing in a live title on the page saves as it is typed, with no blur or Enter, and the bar\'s Title field shows each character as it is typed (#461)', async ({ cwa: t }) => {
  const { page, seed } = t
  const title = (await t.api.create('/component/titles', { title: 'Live title', publishedAt: 'now' }))['@id']
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: title })
  await openEditMode(t)

  await clickTextEnd(page.getByTestId('inline-edit-value').filter({ hasText: 'Live title' }))
  const input = page.getByTestId('inline-edit-editor')
  await eventually(() => input.evaluate(el => document.activeElement === el), 'The title editor was not focused')
  const bar = managerPanel(page).getByRole('textbox', { name: 'Title' })
  await bar.waitFor()

  const patched = text => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.body?.title === text)
  let typed = 'Live title'
  for (const words of [' typed', ' again']) {
    for (const key of words) {
      await page.keyboard.type(key)
      typed += key
      await eventually(async () => await bar.inputValue() === typed, `The bar does not show "${typed}" while it is typed on the page`)
    }
    await eventually(() => patched(typed), `Typing "${typed}" sent no PATCH: ${JSON.stringify(t.rehearsal.writes)}`)
    expect(await input.evaluate(el => document.activeElement === el)).toBe(true)
    expect(await input.textContent()).toBe(typed)
  }
  await t.settle()
})

test('73. publishing an image that has no file shows the refusal on its file field and selects the Upload tab, without a toast or moving focus (#461)', async ({ cwa: t }) => {
  const { page, seed } = t
  const image = (await t.api.create('/component/images', {}))['@id']
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: image })
  await openEditMode(t)
  t.allowConsoleErrors(refusedResource)

  await page.getByRole('group', { name: 'Image component' }).click()
  await page.getByTestId('component-menu').waitFor()
  const tablist = page.getByRole('tablist')
  const upload = tablist.getByRole('tab', { name: /^Upload/ })
  await tablist.getByRole('tab', { name: 'Publish', exact: true }).click()
  assert(await upload.getAttribute('aria-selected') === 'false', 'The Upload tab was still selected')

  const publish = page.getByTestId('component-menu').getByRole('button', { name: /^Publish/ }).first()
  await publish.click()

  await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.startsWith(image) && w.body?.publishedAt === 'now'), `Publish sent no PATCH: ${JSON.stringify(t.rehearsal.writes)}`)
  const line = page.locator('[data-cwa-field="file"] [data-testid="field-status-line"]')
  await eventually(async () => await line.getAttribute('data-line') === 'error', 'The file field does not show the refusal')
  assert(await upload.getAttribute('aria-selected') === 'true', 'The Upload tab holding the refused field was not selected')
  assert(await upload.getAttribute('data-badge') === 'error', 'The Upload tab has no error badge')
  await eventually(async () => await page.getByTestId('bar-summary').getAttribute('data-state') === 'error', 'The bar status does not show the refused field')
  assert(await publish.evaluate(el => el === document.activeElement), 'Showing the refused field moved focus off Publish')
  await t.settle()
  assert(await page.locator('[data-toast-id^="cwa-request-error-"]').count() === 0, 'The refusal was also raised as a toast')
})

async function collectionRoot(page) {
  const root = page.getByRole('group', { name: 'Collection component' })
  await root.waitFor()
  return root
}

test('74. in edit mode a Collection is outlined with a crosshair over its own area and selected by a click there, and a click on one of its item links opens the link menu with Edit Collection, which selects it (#461)', async ({ cwa: t }) => {
  const { page, settle } = t
  const seeded = await seedCollection(t.api, t.rehearsal.token, t.seed)
  await openEditMode(t)
  await page.getByText(collectionTexts.articleA, { exact: true }).waitFor()
  await settle()
  const root = await collectionRoot(page)
  await root.scrollIntoViewIfNeeded()
  await settle()
  const box = await root.boundingBox()
  const own = { x: box.x + 4, y: box.y + box.height - 3 }
  await page.mouse.move(own.x, own.y)
  const outline = await eventually(async () => {
    const [drawn] = await page.getByTestId('hover-outline').evaluateAll(els => els.map((el) => {
      const r = el.getBoundingClientRect()
      return { top: r.top, left: r.left, width: r.width, height: r.height }
    }))
    return drawn && covers(drawn, { top: box.y, left: box.x, width: box.width, height: box.height }) ? drawn : undefined
  }, 'No hover outline was drawn over the Collection')
  assert(outline.width <= box.width + 2, `The hover outline is wider than the Collection: ${JSON.stringify(outline)}`)
  const cursor = await page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).cursor, own)
  assert(cursor === 'crosshair', `The cursor over the Collection is ${cursor}`)

  await page.mouse.click(own.x, own.y)
  await page.getByTestId('component-menu').waitFor()

  const selectedName = async () => (await page.getByTestId('path-selector-name').innerText()).trim()
  await eventually(async () => await selectedName() === 'Collection', 'A click on the Collection\'s own area did not select it')

  await select(page, texts.pageAOther)
  await eventually(async () => await selectedName() !== 'Collection', 'Selecting another component kept the Collection selected')
  await page.getByText(collectionTexts.articleB, { exact: true }).click()
  const menu = linkMenu(page)
  await menu.getByTestId('link-menu-edit').waitFor()
  const rows = await menu.getByRole('menuitem').allInnerTexts()
  assert(rows.length === 2 && rows[0] === 'Edit Collection' && rows[1] === `Visit ${seeded.paths.articleB}`, `The link menu lists ${JSON.stringify(rows)}`)
  await menu.getByTestId('link-menu-edit').click()
  await eventually(async () => await selectedName() === 'Collection', 'Edit Collection in the link menu did not select the Collection')
  assert(page.url().endsWith(t.seed.paths.home), `The item link navigated to ${page.url()}`)
})

test('75. a Collection\'s Data category shows the stored page data collection, and choosing another saves its IRI with the API path prefix and shows it after a reload (#461)', async ({ cwa: t }) => {
  const { page, settle } = t
  const seeded = await seedCollection(t.api, t.rehearsal.token, t.seed, { source: '/page_data/nested_page_datas' })
  const openCategory = async () => {
    await (await collectionRoot(page)).click({ position: { x: 4, y: 4 } })
    await page.getByTestId('component-menu').waitFor()
    await page.getByRole('tab', { name: 'Collection', exact: true }).click()
    const select = page.getByTestId('manager-tab-panel').getByRole('combobox', { name: 'Data category', exact: true })
    await select.waitFor()
    await settle()
    return select
  }
  await openEditMode(t)
  const select = await openCategory()
  assert((await select.innerText()).trim() === 'Nested topics', `The Data category shows ${await select.innerText()}, not the stored Nested topics`)

  await select.click()
  await page.getByRole('option', { name: 'Blog articles', exact: true }).click()
  const write = await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.startsWith(seeded.collection)), 'Choosing a Data category sent no PATCH')
  assert(JSON.stringify(write.body) === JSON.stringify({ resourceIri: `${apiPrefix}/page_data/blog_article_datas` }), `PATCHed ${JSON.stringify(write.body)}`)
  await settle()
  const stored = await t.api.get(seeded.collection)
  assert(stored.resourceIri === `${apiPrefix}/page_data/blog_article_datas`, `The API stored ${stored.resourceIri}`)

  await openEditMode(t)
  const reloaded = await openCategory()
  assert((await reloaded.innerText()).trim() === 'Blog articles', `After a reload the Data category shows ${await reloaded.innerText()}`)
})

test('76. a component on the page three times with unpublished changes: Remove from here on the second takes that one off at the first press, with one request for its position, and the draft and live stay (#461)', async ({ cwa: t }) => {
  const { page, settle } = t
  const second = (await t.api.create('/_/component_positions', { componentGroup: t.seed.iris.pageAGroup, component: t.seed.iris.source }))['@id']
  const third = (await t.api.create('/_/component_positions', { componentGroup: t.seed.iris.pageAGroup, component: t.seed.iris.source }))['@id']
  t.api.track(second)
  t.api.track(third)
  const draftText = 'Shared source component, unpublished'
  const draft = await t.api.patch(t.seed.iris.source, { html: `<p>${draftText}</p>` })
  t.api.track(draft['@id'])
  await openEditMode(t)
  const instances = page.getByText(draftText, { exact: true })
  await eventually(async () => await instances.count() === 3, 'The component is not on the page three times')
  await instances.nth(1).click()
  await page.getByTestId('component-menu').waitFor()
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = dialogWith(page, 'Delete this component?')
  await dialog.getByText('It is used in 4 places and has unpublished changes.').waitFor()
  await dialog.getByRole('button', { name: 'Remove from here', exact: true }).click()
  const del = await binned(t)
  assert(del === second, `moved ${del} to Trash, not the second instance's position ${second}`)
  await eventually(async () => await instances.count() === 2, 'The removed instance is still on the page')
  await settle()
  assert(await instances.count() === 2, `${await instances.count()} instances are on the page`)
  assert(removals(t).length === 1, `Removed ${JSON.stringify(removals(t))}`)
  assert(await t.api.status(t.seed.iris.source) === 200, 'The live component was deleted')
  assert(await t.api.status(draft['@id']) === 200, 'The draft was deleted')
  const left = (await t.api.get(t.seed.iris.pageAGroup)).componentPositions
  assert(!left.includes(second), 'The second position is still in its group')
  assert(left.includes(third), 'The third position was deleted')
})

test('77. a navigation in edit mode drops a selection that left with the page, so Remove from here after selecting the instance on the page shown takes off that one, never the position on the page left behind (#461)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditMode(t)
  await select(page, texts.source)
  await page.evaluate(path => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({ path, query: { cwa_force: 'true' } }), t.seed.paths.second)
  await eventually(() => page.url().startsWith(`${base}${t.seed.paths.second}`), `Expected /second, at ${page.url()}`)
  await page.getByText(texts.pageBOther, { exact: true }).waitFor()
  await settle()
  await eventually(async () => await page.getByTestId('component-menu').count() === 0, 'The selection from the page left behind is still shown')
  await select(page, texts.source)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = dialogWith(page, 'Delete this component?')
  await dialog.getByRole('button', { name: 'Remove from here', exact: true }).click()
  const del = await binned(t)
  assert(del === t.seed.positions.bSource, `moved ${del} to Trash, not this page's position ${t.seed.positions.bSource} (home's is ${t.seed.positions.aSource})`)
  await eventually(async () => await page.getByText(texts.source, { exact: true }).count() === 0, 'The removed instance is still on the page')
  await settle()
  assert(await t.api.status(t.seed.positions.aSource) === 200, 'The position on the page left behind was deleted')
})

async function seedNestedPages(t, children) {
  const name = key => `e2e-${t.rehearsal.token}-${key}`
  const pages = {}
  const paths = {}
  for (const [key, { parent, path }] of Object.entries(children)) {
    const page = await t.api.create('/_/pages', { reference: name(key), title: `E2E ${key}`, layout: t.seed.iris.layout, uiComponent: 'CwaPagePrimaryPageTemplate', isTemplate: false, ...(parent && { parentPage: pages[parent] }) })
    pages[key] = page['@id']
    const group = await t.api.create('/_/component_groups', { reference: `primary_${page['@id']}`, location: page['@id'], pages: [page['@id']] })
    const text = (await t.api.create('/component/html_contents', { html: `<p>E2E ${key} text</p>`, publishedAt: 'now' }))['@id']
    await t.api.create('/_/component_positions', { componentGroup: group['@id'], component: text })
    if (path) {
      paths[key] = `/${name(path)}`
      await t.api.create('/_/routes', { path: paths[key], name: name(key), page: page['@id'] })
    }
  }
  t.rehearsal.writes.length = 0
  return { pages, paths, name }
}

test('78. a child page\'s new route starts with its parent\'s path, locked in front of the path, and is saved under it (api-components-bundle#601)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const { pages, paths } = await seedNestedPages(t, { parent: { path: 'parent' }, child: { parent: 'parent' } })
  await page.goto(`${base}/_cwa/pages/${encodeURIComponent(pages.child)}`)
  await page.getByRole('tab', { name: 'Routes', exact: true }).click()
  await page.getByTestId('routes-add').click()
  await page.getByTestId('route-locked-prefix').waitFor()
  assert(await page.getByTestId('route-locked-prefix').innerText() === `${paths.parent}/`, `Locked ${await page.getByTestId('route-locked-prefix').innerText()}`)
  await page.getByRole('textbox', { name: `Rest of the path after ${paths.parent}/`, exact: true }).fill('our-team')
  await settle()
  await page.getByRole('button', { name: 'Add route', exact: true }).click()
  const post = await eventually(() => t.rehearsal.writes.find(w => w.method === 'POST' && w.path.endsWith('/_/routes')), 'No route was POSTed')
  assert(post.body.path === `${paths.parent}/our-team`, `POSTed the path ${post.body.path}`)
  await page.getByTestId('routes-path').filter({ hasText: `${paths.parent}/our-team` }).waitFor()
})

test('79. moving the page on screen to another parent page moves its route under the new parent, replaces the address with it, and leaves the old path redirecting to it (api-components-bundle#603)', async ({ cwa: t }) => {
  const { page, settle } = t
  const { pages, paths, name } = await seedNestedPages(t, { blog: { path: 'blog' }, news: { path: 'news' }, post: { parent: 'blog', path: 'blog/my-post' } })
  await page.goto(`${t.base}${paths.post}`)
  await page.getByText('E2E post text', { exact: true }).waitFor()
  await settle()
  await page.getByTestId('page-settings').click()
  await page.getByRole('combobox', { name: 'Parent page', exact: true }).click()
  await page.getByRole('option', { name: name('news'), exact: true }).click()
  await settle()
  await page.getByTestId('dialog-save').click()
  const patch = await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.endsWith(pages.post)), 'The page was not PATCHed')
  assert(patch.body.parentPage === pages.news, `PATCHed ${JSON.stringify(patch.body)}`)
  const moved = `${paths.news}/my-post`
  await eventually(() => new URL(page.url()).pathname === moved, `Expected ${moved}, at ${page.url()}`)
  await settle()
  await page.getByText('E2E post text', { exact: true }).waitFor()
  const old = await t.api.get(`/_/routes/${paths.post}`)
  assert(old.redirectPath === moved, `The old path redirects to ${old.redirectPath}`)
})

test('80. the Dashboard\'s top bar centres its links on the bar, and on a phone shows View site with its label and a bottom bar of 56px tabs (#518)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await answerDashboard(t)
  await page.goto(`${base}/_cwa`)
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Data', exact: true }).first().waitFor()
  await settle()
  const centres = await page.evaluate(() => {
    const centre = (element) => {
      const rect = element.getBoundingClientRect()
      return rect.top + rect.height / 2
    }
    const nav = document.querySelector('nav[aria-label="Admin"]')
    return { nav: centre(nav), links: [...nav.querySelectorAll('a')].filter(link => link.offsetParent).map(link => [link.getAttribute('aria-label') || link.textContent.trim(), centre(link)]) }
  })
  assert(centres.links.length > 0, 'No top bar links')
  for (const [name, linkCentre] of centres.links) {
    assert(Math.abs(linkCentre - centres.nav) <= 1, `${name} is centred at ${linkCentre}, the bar at ${centres.nav}`)
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await settle()
  const viewSite = page.getByRole('button', { name: 'View site', exact: true })
  assert(await viewSite.count() === 1, `${await viewSite.count()} View site buttons`)
  assert((await viewSite.innerText()).trim() === 'View site', `View site reads ${await viewSite.innerText()}`)
  const tabHeights = await page.evaluate(() => [...document.querySelectorAll('nav[aria-label="Admin"] li > a, nav[aria-label="Admin"] li > button')].filter(tab => tab.offsetParent).map(tab => tab.getBoundingClientRect().height))
  assert(tabHeights.length > 0 && tabHeights.every(height => height === 56), `Bottom bar tabs are ${tabHeights.join(', ')}px`)
  await page.setViewportSize({ width: 390, height: 480 })
  await page.getByRole('button', { name: 'Sign out', exact: true }).scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await settle()
  const gap = await page.evaluate(() => {
    const bar = [...document.querySelectorAll('nav[aria-label="Admin"]')].find(nav => getComputedStyle(nav).position === 'fixed' && getComputedStyle(nav).display !== 'none')
    const content = [...bar.parentElement.querySelectorAll('*')].filter(element => !bar.contains(element) && getComputedStyle(element).position !== 'fixed' && element.getClientRects().length && !element.closest('nuxt-devtools-frame, #nuxt-devtools-container'))
    return bar.getBoundingClientRect().top - Math.max(...content.map(element => element.getBoundingClientRect().bottom))
  })
  assert(gap >= 0, `The end of the Dashboard is ${-gap}px under the bottom bar`)
})

test('81. the Dashboard lays its areas out as cards of one height in three columns, two or one by width, in line with its heading, Skip to content leads into the one main landmark, and a Dashboard link tabbed to on a phone is never under the header or the bottom bar (#518)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await answerDashboard(t)
  let release
  let released
  await page.route(url => url.search === '?perPage=1', async (route) => {
    await released
    await route.fallback()
  })
  const placed = () => page.evaluate(() => [...document.querySelectorAll('main li, main li a, main li [id]:not([data-testid])')].map((element) => {
    const { top, left, height } = element.getBoundingClientRect()
    return { top, left, height }
  }))
  const totals = page.getByTestId('dashboard-card-total')
  for (const width of [390, 800, 1440]) {
    released = new Promise((resolve) => {
      release = resolve
    })
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${base}/_cwa`)
    await page.locator('main').getByRole('link', { name: 'Data', exact: true }).waitFor()
    await page.waitForFunction(() => {
      const header = document.querySelector('[data-testid="header-bar"]')?.clientHeight
      return header > 0 && document.querySelector('main').getBoundingClientRect().top >= header
    })
    await page.evaluate(() => document.fonts.ready)
    const before = await placed()
    assert(before.length > 0 && await totals.count() === 0, 'The totals were there before the lists answered')
    release()
    await expect(totals).toHaveText(['1,042', '42', '0', '2', '3'].map(total => `${total} in total.`))
    await settle()
    expect(await placed(), `At ${width}px the totals moved the cards`).toEqual(before)
    const badges = await totals.evaluateAll(all => all.map((total) => {
      const badge = total.getBoundingClientRect()
      const card = total.closest('li')
      const { right, top } = card.getBoundingClientRect()
      const text = [...card.querySelectorAll('a, [id]:not([data-testid])')].map((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return range.getBoundingClientRect()
      })
      return {
        fromRight: Math.round(right - badge.right),
        fromTop: Math.round(badge.top - top),
        covers: text.some(box => box.right > badge.left && box.left < badge.right && box.bottom > badge.top && box.top < badge.bottom),
        opens: document.elementFromPoint(badge.left + badge.width / 2, badge.top + badge.height / 2)?.closest('a') !== null || badge.top > innerHeight,
      }
    }))
    for (const badge of badges) {
      assert(badge.fromRight === 18 && badge.fromTop === 16 && !badge.covers && badge.opens, `At ${width}px a total is ${JSON.stringify(badge)}`)
    }
  }
  for (const [width, columns] of [[1280, 3], [800, 2], [390, 1], [1440, 3]]) {
    await page.setViewportSize({ width, height: 900 })
    await settle()
    const layout = await page.evaluate(() => {
      const heading = [...document.querySelectorAll('h2')].find(found => found.textContent.trim() === 'Content')
      const cards = [...document.querySelector(`ul[aria-labelledby="${heading.id}"]`).children].map(card => card.getBoundingClientRect())
      const heights = Map.groupBy(cards, card => Math.round(card.top))
      return {
        lefts: [...new Set(cards.map(card => Math.round(card.left)))],
        uneven: [...heights.values()].filter(row => row.some(card => Math.abs(card.height - row[0].height) > 0.5)).length,
        title: Math.round(document.querySelector('h1').getBoundingClientRect().left),
        wide: document.documentElement.scrollWidth,
        mains: document.querySelectorAll('main, [role="main"]').length,
      }
    })
    assert(layout.lefts.length === columns, `At ${width}px Content has ${layout.lefts.length} columns`)
    assert(layout.lefts[0] === layout.title, `At ${width}px the cards start at ${layout.lefts[0]}, the heading at ${layout.title}`)
    assert(layout.uneven === 0, `At ${width}px ${layout.uneven} rows have cards of different heights`)
    assert(layout.wide <= width, `At ${width}px the page is ${layout.wide}px wide`)
    assert(layout.mains === 1, `${layout.mains} main landmarks`)
    process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/totals-${width}.png`, fullPage: true })
  }

  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press('Tab')
  const first = await page.evaluate(() => ({ text: document.activeElement?.textContent?.trim(), visible: document.activeElement?.getBoundingClientRect().width > 1 }))
  assert(first.text === 'Skip to content' && first.visible, `The first Tab reaches ${first.text}, shown: ${first.visible}`)
  await page.keyboard.press('Enter')
  assert(await page.evaluate(() => document.activeElement?.closest('main')?.id === 'cwa-admin-main'), 'Skip to content left focus outside main')
  await page.keyboard.press('Tab')
  assert(await page.evaluate(() => document.activeElement?.textContent?.trim()) === 'Pages', 'The first Tab after skipping is not the Pages card')

  await page.setViewportSize({ width: 390, height: 480 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await settle()
  await page.locator('main').getByRole('link', { name: 'Pages', exact: true }).focus()
  for (let step = 0; step < 20; step++) {
    const placed = await page.evaluate(() => {
      const focused = document.activeElement
      if (!focused?.closest('main li')) {
        return undefined
      }
      const fixedEdges = [...document.querySelectorAll('[data-cwa-sticky], nav[aria-label="Admin"]')].filter(element => getComputedStyle(element).position === 'fixed' && element.getClientRects().length).map(element => element.getBoundingClientRect())
      const top = Math.max(0, ...fixedEdges.filter(rect => rect.top <= 0).map(rect => rect.bottom))
      const bottom = Math.min(window.innerHeight, ...fixedEdges.filter(rect => rect.top > 0).map(rect => rect.top))
      const rect = focused.getBoundingClientRect()
      return { name: focused.textContent.trim(), top: rect.top, bottom: rect.bottom, clearTop: top, clearBottom: bottom }
    })
    if (!placed) {
      break
    }
    assert(placed.top >= placed.clearTop - 0.5 && placed.bottom <= placed.clearBottom + 0.5, `${placed.name} is at ${placed.top}–${placed.bottom}, the clear space ${placed.clearTop}–${placed.clearBottom}`)
    await page.keyboard.press('Tab')
    await settle()
  }
})

async function addNextTo(page, option) {
  await page.getByTestId('component-menu').getByTestId('button-options').focus()
  await page.keyboard.press('Enter')
  const item = page.getByRole('menuitem', { name: option, exact: true })
  await item.waitFor()
  while (!(await item.evaluate(el => el === document.activeElement))) {
    await page.keyboard.press('ArrowDown')
  }
  await page.keyboard.press('Enter')
  return dialogWith(page, 'Add a component')
}

test('89. adding to a group with one allowed component opens on its detail from the keyboard, adds nothing until Add and closes on Escape; elsewhere the list comes first and only the detail says what it goes after (#533, #534, #536)', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await editLayoutLink(page, 'Second')
  await page.getByTestId('component-menu').waitFor()
  const single = await addNextTo(page, 'Add after')
  await single.getByTestId('add-component-place').waitFor()
  await settle()
  assert(await single.getByTestId('sub-view-back').count() === 0, 'The only component has a Back')
  assert(await page.evaluate(() => document.activeElement?.dataset.testid) === 'add-component-add', 'Add does not have the opening focus')
  assert(/^Adding after Link “Second”$/.test((await single.getByTestId('add-component-place').innerText()).trim()), `The detail says ${await single.getByTestId('add-component-place').innerText()}`)
  assert(!/\btop\b/.test(await single.innerText()), `The dialog names the group: ${await single.innerText()}`)
  assert(t.rehearsal.writes.length === 0, 'Opening the dialog wrote something')
  await page.keyboard.press('Escape')
  await waitForNoDialog(page, 'Escape left the dialog open')

  await openEditMode(t)
  await select(page, texts.source)
  const list = await addNextTo(page, 'Add before')
  await list.getByTestId('combobox-input').waitFor()
  assert(await list.getByTestId('add-component-place').count() === 0 && !/primary|before/.test(await list.innerText()), `The list says where it adds: ${await list.innerText()}`)
  await page.evaluate(() => {
    const frames = []
    window.__cwaBodyFrames = frames
    const sample = () => {
      const main = document.querySelector('[data-testid="dialog"] [data-testid="sub-view-main"]')
      const sub = document.querySelector('[data-testid="dialog"] [data-testid="sub-view"]')
      frames.push({ listShown: !!main && !main.hidden, detailOpacity: sub ? Number(getComputedStyle(sub).opacity) : 0 })
      window.__cwaBodyFrames === frames && requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await list.locator('[role="option"][data-value="HtmlContent"]').click()
  await list.getByTestId('add-component-place').filter({ hasText: `“${texts.source}”` }).waitFor()
  await settle()
  const frames = await page.evaluate(() => {
    const frames = window.__cwaBodyFrames
    window.__cwaBodyFrames = undefined
    return frames
  })
  const blank = frames.filter(frame => !frame.listShown && frame.detailOpacity < 1)
  assert(frames.some(frame => !frame.listShown) && blank.length === 0, `The body showed neither the list nor the detail for ${blank.length} of ${frames.length} frames: ${JSON.stringify(blank.slice(0, 5))}`)
})

test('90. a group with hide-component-search shows the add dialog\'s list without its search, focused, ringed and worked with the keyboard alone (#535)', async ({ cwa: t }) => {
  const { page, seed, settle } = t
  const reference = `${seed.paths.home.slice(1)}-no-search`
  const created = await t.api.create('/_/pages', { reference, title: 'E2E no search', layout: seed.iris.layout, uiComponent: 'CwaPageNestedSubPageTemplate', isTemplate: false })
  const group = await t.api.create('/_/component_groups', { reference: `primary_${created['@id']}`, location: created['@id'], pages: [created['@id']] })
  await t.api.create('/_/component_positions', { componentGroup: group['@id'], component: seed.iris.third })
  await t.api.create('/_/routes', { path: `/${reference}`, name: reference, page: created['@id'] })

  await openEditMode(t, `/${reference}`)
  await select(page, texts.third)
  const dialog = await addNextTo(page, 'Add after')
  await dialog.getByRole('listbox', { name: 'Components', exact: true }).waitFor()
  await settle()
  assert(await dialog.getByTestId('combobox-input').count() === 0, 'The search is shown')
  const focused = () => page.evaluate(() => {
    const style = getComputedStyle(document.activeElement)
    return { role: document.activeElement.getAttribute('role'), value: document.activeElement.dataset.value, ring: style.outlineStyle === 'solid' && style.outlineWidth === '2px' && !/, 0\)$|\/ 0\)$/.test(style.outlineColor) }
  })
  const opened = await focused()
  assert(opened.role === 'listbox' && opened.ring, `The dialog opened with focus on ${JSON.stringify(opened)}`)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  const row = await focused()
  assert(row.role === 'option' && row.ring && await dialog.locator('[role="option"]').nth(1).getAttribute('data-value') === row.value, `Two Downs reached ${JSON.stringify(row)}`)
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('End')
  const last = await focused()
  assert(last.value === await dialog.locator('[role="option"]').last().getAttribute('data-value'), `End reached ${JSON.stringify(last)}`)
  await page.keyboard.press('Enter')
  await dialog.getByTestId('sub-view').waitFor()
  await page.keyboard.press('Escape')
  await eventually(async () => (await focused()).value === last.value, 'Back did not return focus to the row')
  await page.keyboard.press('Escape')
  await waitForNoDialog(page, 'Escape left the dialog open')
})

async function openPagesList(t) {
  const { page, base, rehearsal, settle } = t
  await answerDashboard(t)
  await page.goto(`${base}/_cwa`)
  await settle()
  await page.goto(`${base}/_cwa/pages?perPage=20&search=${rehearsal.token}`)
  await page.getByTestId('list-row-edit').first().waitFor()
  await settle()
}

async function expectPath(page, path) {
  await eventually(() => new URL(page.url()).pathname === path, `Expected ${path}`)
}

test('84. Back from a page left in edit mode to the slide-over it was viewed from leaves a slide-over that closes and a list whose rows open, and once closed Back leaves the list instead of opening it again (#528)', async ({ cwa: t }) => {
  const { page, settle } = t
  const dialog = page.getByTestId('dialog')
  await openPagesList(t)
  const row = page.getByTestId('list-row').filter({ hasText: `e2e-${t.rehearsal.token}-page-a` }).getByTestId('list-row-edit')
  await row.click()
  await settle()
  await page.getByTestId('page-view-on-site').click()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  await page.goBack()
  await dialog.waitFor()
  await settle()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await expectPath(page, '/_cwa/pages')
  await settle()

  await row.click()
  await dialog.waitFor()
  await settle()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await expectPath(page, '/_cwa/pages')

  await page.goBack()
  await expectPath(page, '/_cwa')
  await settle()
  assert(await dialog.count() === 0, 'Back opened the slide-over again')
})

test('85. after Create, closing the new page goes back to the list, and Back then leaves the list, never opening the new page or an empty form (#528)', async ({ cwa: t }) => {
  const { page, settle } = t
  const dialog = page.getByTestId('dialog')
  await openPagesList(t)
  await page.getByRole('button', { name: 'Create page', exact: true }).click()
  await page.getByRole('textbox', { name: 'Reference', exact: true }).fill(`e2e-${t.rehearsal.token}-created`)
  await settle()
  await page.getByTestId('dialog-save').click()
  await eventually(() => /\/_cwa\/pages\/.*pages/.test(decodeURIComponent(page.url())), 'The new page did not open')
  await settle()
  t.api.track(decodeURIComponent(new URL(page.url()).pathname).replace('/_cwa/pages/', ''))
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await expectPath(page, '/_cwa/pages')
  await settle()

  await page.goBack()
  await expectPath(page, '/_cwa')
  await settle()
  assert(await dialog.count() === 0, 'Back opened a slide-over')
})

function adminPagesPath({ rehearsal }) {
  return `/_cwa/pages?search=e2e-${rehearsal.token}`
}

async function openEditModeFromAdmin(t) {
  const { page, base, settle, seed } = t
  await page.goto(`${base}${adminPagesPath(t)}`)
  await page.getByRole('link', { name: /page-a/ }).first().waitFor()
  await settle()
  await page.evaluate(path => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push(path), seed.paths.home)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
}

async function backToAdminPages({ page, settle }) {
  await page.goBack()
  await page.getByRole('link', { name: /page-a/ }).first().waitFor()
  await settle()
}

async function addPlainLink(page, href) {
  await page.evaluate((href) => {
    const link = Object.assign(document.createElement('a'), { href, textContent: 'Plain link' })
    document.querySelector('header a[href="/"]').after(link)
  }, href)
  return page.getByRole('link', { name: 'Plain link', exact: true })
}

test('82. in edit mode a link outside every component, a plain one too, opens the link menu for Visit alone and stays on the page until Visit, and on an admin page the links work as usual, View following at once with edit mode still on (#526)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await openEditModeFromAdmin(t)
  for (const link of [page.locator('header a[href="/"]').first(), await addPlainLink(page, t.seed.paths.second)]) {
    await link.click()
    await linkMenu(page).getByRole('menuitem', { name: /^Visit / }).waitFor()
    assert(await linkMenu(page).getByRole('menuitem').count() === 1, 'A link outside every component offers more than Visit')
    await page.keyboard.press('Escape')
    await linkMenu(page).waitFor({ state: 'detached' })
    await settle()
    assert(page.url() === `${base}${t.seed.paths.home}`, `A link outside every component navigated to ${page.url()}`)
  }

  await backToAdminPages(t)
  await page.getByRole('link', { name: /^View .*page-b/ }).click()
  await page.getByText(texts.pageBOther, { exact: true }).waitFor()
  assert(!(await linkMenu(page).count()), 'View on an admin page opened the link menu')
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  await backToAdminPages(t)
  await page.getByRole('button', { name: 'View site', exact: true }).click()
  await page.getByText(texts.pageBOther, { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  await backToAdminPages(t)
  await page.evaluate(path => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push(path), t.seed.paths.redirect)
  await assertOnSecondPage(t)
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  await (await addPlainLink(page, t.seed.paths.home)).click()
  await linkMenu(page).getByRole('menuitem', { name: /^Visit / }).click()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
})

for (const [scope, selectIn, selectAgain] of [
  ['page', page => select(page, texts.pageAOther), page => select(page, texts.pageAOther)],
  ['layout', async (page) => {
    await editLayoutLink(page, 'Second')
    await page.getByTestId('component-menu').waitFor()
  }, async (page) => {
    await layoutLink(page, 'Second').click()
    await linkMenu(page).getByTestId('link-menu-edit').click()
    await page.getByTestId('component-menu').waitFor()
  }],
]) {
  test(`83. going to an admin page with a ${scope} component selected closes the manager bar, and back on the page edit mode is on and the component can be selected again (#527)`, async ({ cwa: t }) => {
    const { page, settle } = t
    await openEditModeFromAdmin(t)
    await selectIn(page)
    await settle()
    await backToAdminPages(t)
    await eventually(async () => await page.getByTestId('manager-bar').count() === 0, 'The manager bar is still open on the admin page')
    await page.goForward()
    await page.getByText(texts.pageAOther, { exact: true }).waitFor()
    await settle()
    await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
    assert(!(await page.getByTestId('manager-bar').count()), 'The manager bar opened by itself on the way back')
    await selectAgain(page)
  })
}

test('88. in edit mode a component shown as a draft has an orange dot that names it a draft on hover and to a screen reader and selects it on a click; the selected one has none, a first edit adds one, publishing takes it away, and a draft layout link\'s dot asks to edit the layout (#531)', async ({ cwa: t }) => {
  const { page, settle } = t
  const draftText = 'Shared source component, unpublished'
  const draft = await t.api.patch(t.seed.iris.source, { html: `<p>${draftText}</p>` })
  t.api.track(draft['@id'])
  const scheduled = await t.api.create('/component/navigation_links', { label: 'Scheduled link', rawPath: '/scheduled', publishedAt: '2099-01-02T12:00:00.000Z' })
  t.api.track(scheduled['@id'])
  t.api.track((await t.api.create('/_/component_positions', { componentGroup: t.seed.iris.bottomGroup, component: scheduled['@id'] }))['@id'])
  await page.setViewportSize({ width: 1280, height: 800 })
  await openEditMode(t)
  await settle()
  const dots = page.getByTestId('draft-marker')
  const tooltip = page.getByTestId('draft-marker-tooltip')
  const dotOn = async (text) => {
    const [box] = await boxesOf(page, text)
    const found = await dots.evaluateAll((els, rect) => els.findIndex((el) => {
      const r = el.getBoundingClientRect()
      const x = (r.left + r.right) / 2
      const y = (r.top + r.bottom) / 2
      return Math.abs(x - rect.left - rect.width) < 16 && y > rect.top - 4 && y < rect.top + 14
    }), box)
    return found < 0 ? undefined : dots.nth(found)
  }
  await eventually(async () => await dots.count() === 2, 'The draft and the scheduled link are not the only two marked')
  assert(!await dotOn(texts.pageAOther), 'A live component has a dot')

  const sourceDot = await dotOn(draftText)
  await sourceDot.hover()
  await tooltip.getByText('Draft. Visitors don\'t see this version.', { exact: true }).waitFor()
  assert(await page.getByTestId('hover-outline').count() === 1, 'The component\'s hover outline went while the pointer was on its dot')
  await page.mouse.move(0, 0)
  await tooltip.waitFor({ state: 'detached' })
  const described = await page.getByText(draftText, { exact: true }).evaluate((el) => {
    const id = el.closest('[aria-describedby]')?.getAttribute('aria-describedby')
    return id && document.getElementById(id)?.textContent
  })
  assert(described === 'Draft. Visitors don\'t see this version.', `The draft is described as ${described}`)

  await page.setViewportSize({ width: 390, height: 800 })
  await settle()
  await eventually(() => dotOn(draftText), 'The dot did not follow its component at 390')
  const widened = await dots.evaluateAll((els) => {
    const width = document.documentElement.scrollWidth
    els.forEach(el => el.style.display = 'none')
    const without = document.documentElement.scrollWidth
    els.forEach(el => el.style.display = '')
    return width - without
  })
  assert(widened === 0, `The dots widen the page by ${widened}px at 390`)
  await page.setViewportSize({ width: 1280, height: 800 })
  await settle()

  await select(page, texts.pageAOther)
  await page.locator('.ProseMirror[contenteditable=true]').press('End')
  await page.keyboard.type('!')
  const edited = `${texts.pageAOther}!`
  await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH'), 'The edit was not saved')
  await settle()
  assert(!await dotOn(edited), 'The selected component has a dot')

  await (await dotOn(draftText)).click()
  await page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: draftText }).waitFor()
  await eventually(() => dotOn(edited), 'The component edited for the first time has no dot once deselected')
  assert(!await dotOn(draftText), 'The component selected from its dot still has it')

  await page.getByTestId('component-menu').getByRole('button', { name: 'Publish now', exact: true }).click()
  await eventually(async () => !await page.getByTestId('component-menu').count(), 'Publishing did not finish')
  await settle()
  assert(!await dotOn(draftText), 'The published component still has a dot')
  assert(await dots.count() === 2, `${await dots.count()} components are marked after publishing`)

  const linkDot = await dotOn('Scheduled link')
  await linkDot.hover()
  await tooltip.getByText(/^Draft, scheduled to go live on 2 Jan 2099, /).waitFor()
  await linkDot.click()
  await dialogWith(page, 'Edit the shared layout?').waitFor()
  assert(new URL(page.url()).pathname === t.seed.paths.home, `The link's dot navigated to ${page.url()}`)
})

function stateWrites(t) {
  return t.rehearsal.writes.filter(write => write.method === 'PATCH' && write.path.includes('/_/collaboration_states'))
}

function nextStateWrite(t, from, message) {
  return eventually(() => stateWrites(t).length > from, message)
}

async function htmlOnPage(page, text) {
  return (await editorTexts(page)).includes(text)
}

async function seedDrafts(t, { drafted }) {
  const created = {}
  for (const [key, path, field, value] of [['html', 'html_contents', 'html', text => `<p>${text} text</p>`], ['title', 'titles', 'title', text => `${text} title`]]) {
    const live = (await t.api.create(`/component/${path}`, { [field]: value('Live'), publishedAt: 'now' }))['@id']
    await t.api.create('/_/component_positions', { componentGroup: t.seed.iris.pageAGroup, component: live })
    created[key] = { live }
    if (drafted) {
      created[key].draft = (await t.api.patch(live, { [field]: value('Draft') }))['@id']
      t.api.track(created[key].draft)
    }
  }
  t.rehearsal.writes.length = 0
  return created
}

test('86. Edit published version shows the published rich text and title on the page and the drafts again when switched back, and neither version is ever written with the other\'s content (#532)', async ({ cwa: t }) => {
  const { page } = t
  const { html, title } = await seedDrafts(t, { drafted: true })
  const toggle = page.getByRole('switch', { name: 'Edit published version' })
  const publishTab = page.getByRole('tab', { name: 'Publish', exact: true })
  const shownTitle = text => page.getByTestId('inline-edit-value').filter({ hasText: text })
  await openEditMode(t)

  await shownTitle('Draft title').click()
  await page.keyboard.press('Enter')
  await publishTab.click()
  await toggle.click()
  await shownTitle('Live title').waitFor()
  assert(await shownTitle('Draft title').count() === 0, 'The draft title is still on the page')
  await toggle.click()
  await shownTitle('Draft title').waitFor()
  assert(await shownTitle('Live title').count() === 0, 'The published title is still on the page')

  await select(page, 'Draft text')
  await stateCreated(t)
  await placeCaret(page, 'Draft text', 'end')
  await page.keyboard.type(' typed')
  await htmlWrite(t, html.draft, 'Draft text typed')
  await publishTab.click()
  await toggle.click()
  await eventually(() => htmlOnPage(page, 'Live text'), `The published text never showed: ${JSON.stringify(await editorTexts(page))}`)
  assert(!await htmlOnPage(page, 'Draft text typed'), 'The draft text is still on the page')

  await page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: 'Live text' }).waitFor()
  await placeCaret(page, 'Live text', 'end')
  await page.keyboard.type(' typed')
  const liveWrite = await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.startsWith(html.live)), `The published text was never saved: ${JSON.stringify(t.rehearsal.writes)}`)
  assert(liveWrite.path === `${html.live}?published=true` && liveWrite.body.html === '<p>Live text typed</p>', `Sent ${JSON.stringify(liveWrite)}`)
  await t.settle()

  const before = stateWrites(t).length
  await toggle.click()
  await eventually(() => htmlOnPage(page, 'Draft text typed'), `The draft text never came back: ${JSON.stringify(await editorTexts(page))}`)
  assert(!await htmlOnPage(page, 'Live text typed'), 'The published text is still on the page')
  await nextStateWrite(t, before, 'The draft\'s editor never settled')
  await t.settle()

  expect((await t.api.get(`${html.live}?published=true`)).html).toBe('<p>Live text typed</p>')
  expect((await t.api.get(html.draft)).html).toBe('<p>Draft text typed</p>')
  expect((await t.api.get(`${title.live}?published=true`)).title).toBe('Live title')
  expect((await t.api.get(title.draft)).title).toBe('Draft title')
})

test('87. after Delete draft the published rich text and title are on the page, and selecting them again, at once or after leaving edit mode, never brings the draft back (#542)', async ({ cwa: t }) => {
  const { page } = t
  const { html, title } = await seedDrafts(t, { drafted: false })
  const shownTitle = text => page.getByTestId('inline-edit-value').filter({ hasText: text })
  const deleteDraft = async () => {
    await page.getByRole('tab', { name: 'Info', exact: true }).click()
    await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
    await dialogWith(page, 'Delete this component?').getByRole('button', { name: 'Permanently delete draft', exact: true }).click()
    await waitForNoDialog(page, 'The delete dialog did not close')
  }
  await openEditMode(t)

  await clickTextEnd(shownTitle('Live title'))
  await page.keyboard.type(' typed')
  await eventually(() => t.rehearsal.writes.find(w => w.body?.title === 'Live title typed'), 'The title was never saved')
  await t.settle()
  await page.keyboard.press('Enter')
  await deleteDraft()
  await eventually(async () => await shownTitle('Live title').innerText() === 'Live title', 'The published title never came back')
  await shownTitle('Live title').click()
  await page.keyboard.press('Enter')

  await select(page, 'Live text')
  await stateCreated(t)
  await placeCaret(page, 'Live text', 'end')
  await page.keyboard.type(' typed')
  await htmlWrite(t, html.live, 'Live text typed')
  await nextStateWrite(t, 0, 'The draft\'s state was never stored')
  await t.settle()
  await deleteDraft()
  await eventually(() => htmlOnPage(page, 'Live text'), `The published text never came back: ${JSON.stringify(await editorTexts(page))}`)
  const deletedAt = t.rehearsal.writes.length
  const statesBefore = stateWrites(t).length

  await select(page, 'Live text')
  await nextStateWrite(t, statesBefore, 'The editor never settled on the published text')
  await t.settle()
  assert(await htmlOnPage(page, 'Live text'), `The page shows ${JSON.stringify(await editorTexts(page))}`)

  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await select(page, 'Live text')
  await t.settle()
  const written = t.rehearsal.writes.slice(deletedAt).filter(w => !w.path.includes('/_/collaboration_states'))
  assert(written.length === 0, `Something was written after the draft was deleted: ${JSON.stringify(written)}`)
  for (const iri of [html.live, title.live]) {
    const resource = await t.api.get(iri)
    assert(resource['@id'] === iri && resource._metadata.publishable.published === true, `A draft is back: ${JSON.stringify(resource)}`)
  }
})

test('91. in edit mode a title marked as a page settings field is outlined and opened by a click, and by keyboard is edited and saved onto the page, with focus back on it and edit mode still on, while a component inside a marked element is outlined and selected itself (#540)', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  const name = key => `e2e-${t.rehearsal.token}-${key}`
  const path = `/${name('marked')}`
  const marked = await t.api.create('/_/pages', { reference: name('marked'), title: 'E2E marked title', layout: seed.iris.layout, uiComponent: 'CwaPageArticlePageTemplate', isTemplate: false })
  const group = await t.api.create('/_/component_groups', { reference: `primary_${marked['@id']}`, location: marked['@id'], pages: [marked['@id']] })
  await t.api.create('/_/component_positions', { componentGroup: group['@id'], component: seed.iris.third })
  await t.api.create('/_/routes', { path, name: name('marked'), page: marked['@id'] })

  await openEditMode({ page, base, settle, seed }, path)
  await settle()
  const title = page.getByRole('heading', { level: 1 })
  const dialog = page.getByTestId('dialog')
  const fieldFocused = field => eventually(() => page.evaluate(wanted => document.activeElement?.closest('[data-cwa-field]')?.getAttribute('data-cwa-field') === wanted, field), `The ${field} field is not focused`)
  const outlined = selector => eventually(() => page.evaluate(wanted => document.querySelectorAll('[data-cwa-hovered]').length === 1 && !!document.querySelector('[data-cwa-hovered]').matches(wanted), selector), `${selector} is not the one outlined`)

  await title.hover()
  await outlined('h1[data-cwa-page-field="title"]')
  await title.click()
  await dialog.waitFor()
  await fieldFocused('title')
  await settle()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  await page.getByRole('link', { name: 'No description yet' }).focus()
  await page.keyboard.press('Enter')
  await linkMenu(page).getByTestId('link-menu-page-settings').waitFor()
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  await fieldFocused('metaDescription')
  await settle()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await eventually(() => page.evaluate(() => document.activeElement?.textContent?.trim() === 'No description yet'), 'Focus did not return to the link')

  await title.focus()
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  await fieldFocused('title')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('E2E new title')
  await settle()
  await page.getByTestId('dialog-save').click()
  await dialog.waitFor({ state: 'detached' })
  await eventually(async () => (await title.innerText()) === 'E2E new title', 'The title on the page did not change')
  await eventually(() => title.evaluate(el => document.activeElement === el), 'Focus did not return to the title')
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  const component = page.getByText(texts.third, { exact: true })
  await component.hover()
  await outlined(':not([data-cwa-page-field])')
  await select(page, texts.third)
  assert(await dialog.count() === 0, 'The page settings opened for a component inside a marked element')
})

test('92. an element an app hides with [data-cwa-editing] is gone while editing and back after Done, and nothing is hidden by default (#541)', async ({ cwa: t }) => {
  const { page } = t
  await openEditMode(t)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="chat" style="position:fixed;bottom:0;right:0">Chat</div><div id="other" style="position:fixed;bottom:0;left:0">Other</div>')
    document.head.insertAdjacentHTML('beforeend', '<style>[data-cwa-editing] #chat { display: none !important; }</style>')
  })
  await page.locator('#chat').waitFor({ state: 'hidden' })
  assert(await page.locator('#other').isVisible(), 'An element no rule names is hidden while editing')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.locator('#chat').waitFor({ state: 'visible' })
})

const signedOutResource = /^Failed to load resource: the server responded with a status of (401|404)/

function pushInApp(page, path) {
  return page.evaluate(to => void document.querySelector('#__nuxt').__vue_app__.$nuxt.$router.push(to), path)
}

test('93. the login page sends someone signed in on to where they were going, in edit mode too and without a place in the history, and shows its form with no admin bar once the session is gone (#539)', async ({ cwa: t, stack }) => {
  const { page, base, seed, settle } = t
  const { home, second } = seed.paths
  const edit = page.getByRole('button', { name: 'Edit', exact: true })
  const username = page.locator('input[name="username"]')
  t.allowConsoleErrors(signedOutResource)

  await page.goto(`${base}/login?redirect=${home}`)
  await edit.waitFor()
  await expectPath(page, home)
  assert(await username.count() === 0, 'A signed-in admin got the sign-in form')
  await settle()

  await pushInApp(page, `/login?redirect=${second}`)
  await expectPath(page, second)
  await settle()
  await page.goBack()
  await expectPath(page, home)
  await settle()

  const homeText = await page.locator('#__nuxt').innerText()
  await pushInApp(page, `/login?redirect=${home}`)
  await page.waitForResponse(response => response.url().endsWith('/me'))
  await settle()
  await expectPath(page, home)
  expect(await page.locator('#__nuxt').innerText(), 'The login page sent someone back to the page they were on, which went blank').toBe(homeText)

  await edit.click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await pushInApp(page, `/login?redirect=${second}&cwa_force=true`)
  await expectPath(page, second)
  await settle()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await edit.waitFor()

  await page.evaluate(url => fetch(url, { method: 'POST', credentials: 'include' }), `${stack.rehearsal.origin}${apiPrefix}/logout`)
  await pushInApp(page, `/login?redirect=${home}`)
  await username.waitFor()
  await settle()
  await expectPath(page, '/login')
  assert(await edit.count() === 0, 'The login page shows the admin bar')

  await username.fill('admin')
  await page.locator('input[type="password"]').fill('admin')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await edit.waitFor()
  await expectPath(page, home)
  await settle()
  await page.goBack()
  await expectPath(page, second)
})

test('94. Sign out on the Dashboard works with edit mode still on, after the browser\'s Back from a page being edited (#539)', async ({ cwa: t }) => {
  const { page, base, seed, settle } = t
  await answerDashboard(t)
  t.allowConsoleErrors(signedOutResource)
  await page.goto(`${base}/_cwa`)
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor()
  await settle()
  await pushInApp(page, seed.paths.home)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await settle()
  await page.goBack()
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor()
  await settle()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#cwa-admin-main').getByRole('button', { name: 'Sign out', exact: true }).click()
  await expectPath(page, '/')
  await settle()
  assert(t.rehearsal.writes.some(write => write.path.endsWith('/logout')), 'Nothing signed out')
  assert(await page.getByRole('button', { name: /^(Edit|Done)$/ }).count() === 0, 'The admin bar is still there')
})

test('95. the add component dialog\'s empty search shows no highlighted row once the pointer has left the list, and found text is marked where it was found, in sight (#533)', async ({ cwa: t }) => {
  const { page, settle } = t
  await openEditMode(t)
  await select(page, texts.source)
  const dialog = await addNextTo(page, 'Add before')
  const search = dialog.getByTestId('combobox-input')
  await search.waitFor()
  await settle()
  const highlighted = dialog.locator('[role="option"][data-highlighted]')
  await dialog.locator('[role="option"]').nth(1).hover()
  await highlighted.waitFor()
  await search.click()
  await eventually(async () => await highlighted.count() === 0, 'A row is still highlighted after the pointer left it')

  await page.keyboard.press('ArrowDown')
  await highlighted.waitFor()
  const chosen = await highlighted.getAttribute('data-value')
  await page.keyboard.press('Enter')
  await dialog.getByTestId('add-component-detail').waitFor()
  await page.keyboard.press('Escape')
  await eventually(async () => await highlighted.count() === 1 && await highlighted.getAttribute('data-value') === chosen, 'Back from the detail lost the keyboard\'s row')

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await search.fill('text')
    const marks = dialog.locator('[role="option"] mark')
    await marks.first().waitFor()
    const hidden = await marks.evaluateAll(all => all.filter((mark) => {
      const box = mark.getBoundingClientRect()
      const row = mark.closest('[aria-hidden], [id$="-name"]').getBoundingClientRect()
      return box.right > row.right + 1 || box.bottom > row.bottom + 4
    }).map(mark => mark.parentElement.textContent))
    assert(!hidden.length, `At ${width}px the found text is cut off in ${hidden}`)
    await search.fill('')
  }
})

test('96. a direct load of the login page whose server never gets the API\'s cookie gets the form from the server, and the browser sends someone signed in on (#539)', async ({ cwa: t }) => {
  const { page, base, seed, settle } = t
  await answerDashboard(t)
  const context = page.context()
  const cookies = (await context.cookies()).filter(({ name }) => name !== 'cwa_auth')
  for (const cookie of cookies) {
    await context.clearCookies({ name: cookie.name })
  }
  await context.addCookies(cookies.map(cookie => ({ ...cookie, path: apiPrefix })))
  const response = await page.goto(`${base}/login?redirect=${seed.paths.home}`)
  const html = await response.text()
  assert(response.status() === 200 && html.includes('name="username"'), `The server answered ${response.status()} without the sign-in form`)
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  await expectPath(page, seed.paths.home)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  assert(await page.locator('input[name="username"]').count() === 0, 'The sign-in form is still there')

  await page.goto(`${base}/_cwa`)
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor()
  await settle()
})

async function viewSiteFromError({ page, settle }, status) {
  await page.getByText(status, { exact: true }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'View site', exact: true }).click()
}

test('98. View site on an error page goes back to the last page that loaded, after a missing page, an API failure, a redirect to a page that fails, and while editing', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  t.allowConsoleErrors(notFoundResource, /^Failed to load resource: the server responded with a status of 500/)
  let failing = true
  await page.route(url => url.pathname.endsWith(`/_/routes/${seed.paths.second}`), async (route) => {
    if (!failing) {
      return route.fallback()
    }
    await expectPath(page, seed.paths.second)
    await route.fulfill({ status: 500, headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, contentType: 'application/ld+json', body: '{}' })
  })
  await page.route(url => url.pathname.endsWith(`/_/routes/${seed.paths.home}-missing`), async (route) => {
    await expectPath(page, `${seed.paths.home}-missing`)
    await route.fallback()
  })
  const onPageA = async () => {
    await expectPath(page, seed.paths.home)
    await page.getByText(texts.pageAOther, { exact: true }).waitFor()
    await settle()
  }

  await page.goto(`${base}${seed.paths.home}`)
  await onPageA()
  await pushInApp(page, `${seed.paths.home}-missing`)
  await viewSiteFromError(t, '404')
  await onPageA()

  await pushInApp(page, seed.paths.second)
  await viewSiteFromError(t, '500')
  await onPageA()

  await pushInApp(page, seed.paths.redirect)
  await viewSiteFromError(t, '500')
  await onPageA()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await pushInApp(page, { path: `${seed.paths.home}-missing`, query: { cwa_force: 'true' } })
  await viewSiteFromError(t, '404')
  await onPageA()
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  failing = false
  await pushInApp(page, seed.paths.redirect)
  await assertOnSecondPage(t)
})

test('99. View site on an error page loads the home page again when the home page is the one that failed', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(notFoundResource)
  await page.route(url => ['/_/routes//', '/_/resource_manifest//'].some(path => url.pathname.endsWith(path)), async (route) => {
    await expectPath(page, '/')
    await route.fulfill({ status: 404, headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, contentType: 'application/ld+json', body: '{}' })
  })
  await page.route(`${base}/`, route => route.request().isNavigationRequest() ? route.fulfill({ contentType: 'text/html', body: '<p>Loaded again</p>' }) : route.fallback())
  await answerNoAssistants(t)
  await page.goto(`${base}/_cwa/account`)
  await page.getByRole('heading', { name: 'My profile' }).waitFor()
  await settle()
  await pushInApp(page, '/')
  await viewSiteFromError(t, '404')
  await page.getByText('Loaded again', { exact: true }).waitFor()
})

test('100. with edit mode on, an admin page and an error page have the header menu, whose links work, and a phone\'s admin page keeps its bottom bar', async ({ cwa: t }) => {
  const { page, seed, settle } = t
  await answerDashboard(t)
  t.allowConsoleErrors(notFoundResource)
  const missing = `${seed.paths.home}-missing`
  await page.route(url => url.pathname.endsWith(`/_/routes/${missing}`), async (route) => {
    await expectPath(page, missing)
    await route.fallback()
  })
  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  const openDashboard = async () => {
    await menu.click()
    await page.getByRole('navigation', { name: 'Admin menu' }).getByRole('link', { name: 'Dashboard', exact: true }).click()
    await expectPath(page, '/_cwa')
    await settle()
  }

  await openEditModeFromAdmin(t)
  assert(await menu.count() === 0, 'The page being edited has the menu')
  await backToAdminPages(t)
  await openDashboard()
  assert(await page.evaluate(() => document.documentElement.hasAttribute('data-cwa-editing')), 'Edit mode ended')

  await pushInApp(page, missing)
  await page.getByText('404', { exact: true }).waitFor()
  await settle()
  await openDashboard()

  await page.setViewportSize({ width: 390, height: 844 })
  assert(!await menu.isVisible(), 'A phone has the header menu as well as the bottom bar')
  await page.getByTestId('admin-bottom-bar-label').filter({ hasText: 'Dashboard' }).waitFor()
  await pushInApp(page, missing)
  await page.getByText('404', { exact: true }).waitFor()
  await settle()
  await openDashboard()
})

test('101. deleting another page from settings opened through data-cwa-page stays on the page being edited, and deleting the parent on screen leaves for the Pages list', async ({ cwa: t }) => {
  const { page, base, seed, settle } = t
  t.allowConsoleErrors(notFoundResource)
  const name = key => `e2e-${t.rehearsal.token}-${key}`
  const createPage = (key, data = {}) => t.api.create('/_/pages', { reference: name(key), title: `E2E ${key}`, layout: seed.iris.layout, uiComponent: 'CwaPageArticlePageTemplate', isTemplate: false, ...data })
  const other = await createPage('other')
  const parent = await createPage('parent')
  const child = await createPage('child', { parentPage: parent['@id'] })
  const path = `/${name('child')}`
  await t.api.create('/_/routes', { path, name: name('child'), page: child['@id'] })
  const deleteThroughMark = async ({ '@id': iri, reference }) => {
    const title = page.getByRole('heading', { level: 1 }).first()
    await title.evaluate((el, value) => el.setAttribute('data-cwa-page', value), iri)
    await title.click()
    const dialog = page.getByTestId('dialog')
    await dialog.waitFor()
    await settle()
    await dialog.getByRole('tab', { name: 'Info', exact: true }).click()
    await page.getByTestId('page-delete').click()
    await page.getByTestId('confirm-typed').fill(reference)
    await page.getByTestId('confirm').getByRole('button', { name: 'Permanently delete', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    assert(t.rehearsal.writes.some(w => w.method === 'DELETE' && w.path.startsWith(iri)), `${reference} was not deleted`)
    await settle()
  }

  await page.route(url => url.pathname.endsWith('/_/pages') && !url.search, route => route.fulfill({ headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, contentType: 'application/ld+json', body: '{"member":[],"totalItems":0}' }))
  await openEditMode(t, path)
  await settle()
  await deleteThroughMark(other)
  await expectPath(page, path)
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()

  await deleteThroughMark(parent)
  await expectPath(page, '/_cwa/pages')
  await page.getByText(name('child'), { exact: true }).first().waitFor()
  await settle()
})

test('102. Go back home on an error page opens the home page, for an admin, in edit mode and for a visitor, and shows its error when the home page fails too', async ({ cwa: t }) => {
  const { page, base, seed, settle } = t
  t.allowConsoleErrors(signedOutResource)
  const missing = `${seed.paths.home}-missing`
  let homeFails = false
  await page.route(url => ['/_/routes//', '/_/resource_manifest//'].some(path => url.pathname.endsWith(path)), async (route) => {
    await expectPath(page, '/')
    if (homeFails) {
      return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, contentType: 'application/ld+json', body: '{}' })
    }
    await route.fulfill({ response: await route.fetch({ url: route.request().url().replace(/\/$/, seed.paths.home) }) })
  })
  await page.route(url => url.pathname.endsWith(`/_/routes/${missing}`), async (route) => {
    await expectPath(page, missing)
    await route.fallback()
  })
  const goBackHome = async () => {
    await page.getByText('404', { exact: true }).waitFor()
    await settle()
    await page.getByRole('button', { name: 'Go back home', exact: true }).click()
    await expectPath(page, '/')
    await page.getByText(homeFails ? 'No page here yet' : texts.pageAOther, { exact: true }).waitFor()
    await settle()
  }
  const fromMissingPage = async () => {
    for (const fails of [true, false]) {
      homeFails = fails
      await pushInApp(page, { path: missing, query: { cwa_force: 'true' } })
      await goBackHome()
    }
  }

  await page.goto(`${base}${seed.paths.home}`)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  await fromMissingPage()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await fromMissingPage()

  await page.context().clearCookies()
  await page.goto(`${base}${missing}`)
  await goBackHome()
  await fromMissingPage()
})

test('105. no admin page is wider than a 390 phone in an app whose body is a flex row, whatever its filters and rows hold', async ({ cwa: t }) => {
  const { page, base, settle, allowConsoleErrors } = t
  allowConsoleErrors(notFoundResource)
  await answerDashboardTotals(t)
  await answerNoAssistants(t)
  const order = { '@id': '/fixture/orders/1', '@type': 'FixtureOrder', 'number': 'ORDER-0001', 'customerEmail': `${'a-customer-with-a-long-name-'.repeat(4)}@example.com`, 'state': 'paid', 'total': 2499, 'currency': 'GBP' }
  await page.route('**/fixture/orders**', route => route.request().resourceType() === 'document' ? route.fallback() : route.fulfill({ contentType: 'application/ld+json', body: JSON.stringify({ '@id': '/fixture/orders', '@type': 'Collection', 'totalItems': 1, 'member': [order] }), headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } }))
  await page.setViewportSize({ width: 390, height: 844 })
  const wide = []
  for (const path of ['', '/pages', '/layouts', '/data', '/data/blogArticleData', '/routes', '/users', '/fixture/orders', '/fixture/products', '/orphaned', '/settings', '/account']) {
    await page.goto(`${base}/_cwa${path}`)
    await page.locator('#cwa-admin-main').locator('h1, h2').first().waitFor()
    await settle()
    const width = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.getElementById('__nuxt').offsetWidth))
    width > 390 && wide.push(`/_cwa${path} is ${width}px`)
    if (path === '/fixture/orders') {
      await page.getByText(order.number).waitFor()
      const lines = await page.getByTestId('list-toolbar').evaluate(toolbar => new Set([...toolbar.querySelectorAll('button, input, [role=combobox]')].filter(control => control.getClientRects().length).map(control => Math.round(control.getBoundingClientRect().top))).size)
      assert(lines > 1, 'The filters fit on one line at 390, so they prove nothing')
      process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/orders-390.png` })
    }
  }
  assert(!wide.length, wide.join(', '))
})

test('106. the admin takes the site\'s fonts until the site sets --cwa-admin-font, which changes the header, bar, menu, dialog, /_cwa pages and toasts but never the page, its in-page editor or the login page', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(signedOutResource)
  const siteFonts = () => page.addStyleTag({ content: '@layer base { html, body { font-family: Georgia } h1, h2, h3 { font-family: Palatino } }' })
  const setAdminFont = font => page.evaluate(value => value ? document.documentElement.style.setProperty('--cwa-admin-font', value) : document.documentElement.style.removeProperty('--cwa-admin-font'), font)
  const fontsIn = locator => locator.first().evaluate(root => [root, ...root.querySelectorAll('*')].filter(element => !element.closest('svg, code, kbd, .cwa\\:font-mono')).map(element => getComputedStyle(element).fontFamily))
  const withoutTheClass = async (locator) => {
    const marked = await page.evaluateHandle(() => [...document.getElementsByClassName('cwa:admin-font')])
    await marked.evaluate(elements => elements.forEach(element => element.classList.remove('cwa:admin-font')))
    const fonts = await fontsIn(locator)
    await marked.evaluate(elements => elements.forEach(element => element.classList.add('cwa:admin-font')))
    return fonts
  }
  const isAdmin = async (what, locator) => {
    await locator.first().waitFor()
    const unset = await fontsIn(locator)
    expect(unset, `${what} with no admin font`).toEqual(await withoutTheClass(locator))
    assert(unset.every(font => ['Georgia', 'Palatino'].includes(font)), `${what} is in ${[...new Set(unset)]} with no admin font`)
    await setAdminFont('Verdana')
    const set = [...new Set(await fontsIn(locator))]
    await setAdminFont()
    expect(set, `${what} with an admin font`).toEqual(['Verdana'])
  }
  const isSite = async (what, locator) => {
    await locator.first().waitFor()
    await setAdminFont('Verdana')
    const fonts = await fontsIn(locator)
    await setAdminFont()
    assert(fonts.every(font => ['Georgia', 'Palatino'].includes(font)), `${what} is in ${[...new Set(fonts)]}`)
  }

  await openEditMode(t)
  await siteFonts()
  await select(page, texts.source)
  await isAdmin('The header', page.getByRole('button', { name: 'Done', exact: true }))
  await isAdmin('The bar', page.getByTestId('manager-bar'))
  await isSite('The in-page editor', page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: texts.source }))
  await isSite('The page', page.getByText(texts.pageAOther, { exact: true }))
  await page.getByTestId('component-menu').getByTestId('button-options').click()
  await isAdmin('The menu', page.getByRole('menu'))
  await page.keyboard.press('Escape')

  await page.goto(`${base}${adminPagesPath(t)}`)
  await siteFonts()
  await page.getByRole('link', { name: /page-a/ }).first().waitFor()
  await settle()
  await isAdmin('The list', page.locator('#cwa-admin-main'))
  await page.getByRole('link', { name: /page-a/ }).first().click()
  const dialog = page.getByTestId('dialog')
  const title = dialog.getByRole('textbox', { name: 'SEO page title' })
  await title.waitFor()
  await settle()
  await isAdmin('The dialog', dialog)
  await title.fill('E2E page in another font')
  await dialog.getByRole('button', { name: /^Save/ }).click()
  await isAdmin('The toast', page.locator('[data-toast-id]').filter({ hasText: 'Page saved' }))
  await settle()

  await page.context().clearCookies()
  await page.goto(`${base}/login`)
  await siteFonts()
  await page.locator('input[name="username"]').waitFor()
  await settle()
  await isSite('The login page', page.locator('form'))
  await isSite('The login page\'s heading', page.locator('h1, h2'))
})

test('107. a private file on an extension\'s own resource, in its dialog: a file over the server\'s limit is refused with Retry, the upload names its file, its name downloads it, and Remove asks first', async ({ cwa: t }) => {
  const { page, base, allowConsoleErrors } = t
  allowConsoleErrors(/413/)
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'accept,content-type,path,x-cwa-client-id,if-match', 'access-control-allow-methods': 'GET,POST,PATCH' }
  const uploads = []
  let invoice = false
  let release
  const order = () => ({
    '@id': '/fixture/orders/1', '@type': 'Order', 'number': 'ORDER-0001', 'customerEmail': 'reader@example.com', 'state': 'cancelled', 'total': 2499, 'currency': 'GBP', 'lines': [],
    '_metadata': { persisted: true, ...(invoice && { mediaObjects: { invoice: [{ contentUrl: `${base}/fixture/orders/1/download/invoice`, formattedFileSize: '12 KB', mimeType: 'application/pdf' }] } }) },
  })
  await page.route('**/fixture/orders**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/ld+json', body: JSON.stringify(body), headers })
    if (path.endsWith('/download/invoice')) {
      return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4 invoice', headers: { 'content-disposition': 'attachment; filename="invoice-0001.pdf"' } })
    }
    if (request.resourceType() === 'document') {
      return route.fallback()
    }
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    if (path.endsWith('/upload')) {
      uploads.push(request.postData() ?? '')
      if (uploads.length === 1) {
        return json({}, 413)
      }
      await new Promise((resolve) => {
        release = resolve
      })
      invoice = true
      return json(order())
    }
    if (request.method() === 'PATCH') {
      assert(request.postDataJSON().invoice === null, `Remove sent ${request.postData()}`)
      invoice = false
      return json(order())
    }
    return json(path.endsWith('/1') ? order() : { '@id': '/fixture/orders', '@type': 'Collection', 'totalItems': 1, 'member': [order()] })
  })
  await page.goto(`${base}/_cwa/fixture/orders`)
  await page.getByRole('link', { name: 'ORDER-0001' }).click()
  const dialog = page.getByTestId('dialog')
  const field = dialog.getByTestId('file-upload')
  const name = field.getByTestId('file-name')
  await name.getByText('No file').waitFor()

  await field.getByTestId('file-picker').setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await dialog.getByTestId('field-error').getByText('The file is larger than the server accepts.').waitFor()
  await dialog.getByTestId('file-retry').click()
  await page.locator('[data-testid="file-choose"][aria-busy="true"]').waitFor()
  await expect.poll(() => !!release).toBe(true)
  release()
  await name.getByText('Invoice · 12 KB').waitFor()
  assert(uploads.length === 2 && uploads.every(body => body.includes('name="invoice"; filename="invoice.pdf"')), 'The file was not sent as the invoice field')
  assert(await dialog.getByTestId('file-retry').count() === 0, 'Retry is still offered')
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/file-field.png` })

  const desktop = page.viewportSize()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const font of ['Verdana', 'Georgia']) {
    const style = await page.addStyleTag({ content: `html, body, button { font-family: ${font} }` })
    const right = await field.evaluate(root => Math.max(...[root, ...root.querySelectorAll('a, button')].map(element => element.getBoundingClientRect().right)))
    assert(right <= 390, `In ${font} the file field ends at ${right}px on a 390 phone`)
    process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/file-field-390-${font}.png` })
    await style.evaluate(element => element.remove())
  }
  await page.setViewportSize(desktop)

  const href = await name.getAttribute('href')
  assert(href === `${base}/fixture/orders/1/download/invoice?download=true`, `The download is ${href}`)
  await field.getByTestId('file-remove').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Permanently delete', exact: true }).click()
  await name.getByText('No file').waitFor()
})

test('119. a page data page with an accented path shows its own slot component from the server, after a link and after a Mercure re-fetch, always asked for with the same encoded path', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const articles = await seedArticlePages(t.api, t.rehearsal.token, t.seed, { slugA: 'łódź-café' })
  const slotPaths = []
  page.on('request', (request) => {
    if (request.method() === 'GET' && request.url().endsWith(articles.iris.slotPosition)) {
      slotPaths.push(request.headers().path)
    }
  })
  const slot = page.getByText(articleTexts.slotA, { exact: true })
  const encoded = encodeURI(articles.paths.articleA)

  const response = await page.goto(`${base}${encoded}`)
  assert(response.status() === 200, `The page answered ${response.status()}`)
  assert((await response.text()).includes(`<p>${articleTexts.slotA}</p>`), 'The server did not render the slot component')
  await slot.waitFor()
  await settle()

  await layoutLink(page, 'Home').click()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await settle()
  slotPaths.length = 0
  await layoutLink(page, 'Article A').click()
  await slot.waitFor()
  await settle()
  expect(new URL(page.url()).pathname).toBe(encoded)
  expect([...new Set(slotPaths)]).toEqual([encoded])

  slotPaths.length = 0
  const pageData = await t.api.get(articles.iris.articleA)
  t.publish({ ...pageData, htmlContent: articles.iris.fallback })
  await eventually(() => slotPaths.length, 'The slot position was not re-fetched')
  await settle()
  expect(slotPaths).toEqual([encoded])
  await slot.waitFor()
})

test('110. a layout group whose response comes after the page is shown is waited for, never looked up by its reference', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  const lookups = []
  page.on('request', (request) => {
    if (/\/component_groups\/[a-z]+_\//.test(request.url())) {
      lookups.push(request.url())
    }
  })
  let release
  const released = new Promise((resolve) => {
    release = resolve
  })
  await page.route(url => url.pathname.endsWith(seed.iris.topGroup), async (route) => {
    await released
    await route.fallback()
  })
  await answerNoAssistants(t)
  await page.goto(`${base}/_cwa/account`)
  await page.getByRole('heading', { name: 'My profile' }).waitFor()
  await settle()
  await pushInApp(page, seed.paths.home)
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert(!await layoutLink(page, 'Second').count(), 'The top group was shown before its response')
  release()
  await layoutLink(page, 'Second').waitFor()
  await settle()
  assert(!lookups.length, `Looked up by reference: ${lookups.join(', ')}`)
})

test('120. while /me is held a visitor\'s page works, an admin with the cookie sees the page move once, for 3 seconds at most before it works, and one without the cookie gets the header when it answers', async ({ cwa: t }) => {
  test.slow()
  const { page, base, seed, settle } = t
  t.allowConsoleErrors(signedOutResource)
  const context = page.context()
  const cookies = await context.cookies()
  const edit = page.getByRole('button', { name: 'Edit', exact: true })
  let checks = []
  await page.route(`**${apiPrefix}/me`, async (route) => {
    await new Promise(resolve => checks.push(resolve))
    await route.fallback()
  })
  await page.addInitScript((text) => {
    window.tops = []
    const sample = () => {
      const found = document.body && [...document.body.querySelectorAll('p')].find(el => el.textContent.trim() === text)
      const top = found && Math.round(found.getBoundingClientRect().top)
      if (typeof top === 'number' && window.tops.at(-1) !== top) {
        window.tops.push(top)
      }
      requestAnimationFrame(sample)
    }
    sample()
  }, texts.pageAOther)

  const open = async (path, kept) => {
    checks = []
    await context.clearCookies()
    await context.addCookies(cookies.filter(({ name }) => kept.includes(name)))
    await page.goto(`${base}${path}`)
  }
  const held = () => eventually(() => checks.length === 1, `${checks.length} /me requests are held, not 1`)
  const release = () => checks.forEach(answer => answer())
  const hydrated = () => page.evaluate(() => window.useNuxtApp?.().isHydrating === false)
  const followLink = async (name, text) => {
    await page.evaluate(() => {
      window.sameDocument = true
    })
    await layoutLink(page, name).click()
    await page.getByText(text, { exact: true }).waitFor()
    assert(await page.evaluate(() => window.sameDocument), `${name} loaded a new document`)
  }

  await open(seed.paths.home, [])
  await held()
  await followLink('Second', texts.pageBOther)
  const shown = await page.getByText(texts.pageBOther, { exact: true }).elementHandle()
  release()
  await settle()
  assert(await shown.evaluate(el => el.isConnected), 'A visitor\'s refused /me redrew the page')
  assert(checks.length === 1, `A visitor sent ${checks.length} /me requests`)
  assert(await edit.count() === 0, 'A visitor got the admin header')

  await open(seed.paths.home, ['cwa_auth', 'api_component'])
  await held()
  assert(!await hydrated(), 'The page hydrated without waiting for a signed-in admin')
  release()
  await edit.waitFor()
  await settle()
  const moves = await page.evaluate(() => window.tops)
  assert(moves.length === 2, `With the cookie the page was at ${moves}`)

  await open(seed.paths.home, ['cwa_auth', 'api_component'])
  await held()
  await eventually(hydrated, 'The page never hydrated with /me held')
  await followLink('Second', texts.pageBOther)
  assert((await context.cookies()).find(({ name }) => name === 'cwa_auth').value === '1', 'The time limit signed the admin out')
  assert(checks.length === 1, `The time limit sent /me again: ${checks.length}`)
  release()
  await edit.waitFor()
  await settle()

  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  for (const [path, text, admin] of [[seed.paths.home, texts.pageAOther, edit], ['/no-such-page', '404', menu]]) {
    await open(path, ['api_component'])
    await held()
    await page.getByText(text, { exact: true }).first().waitFor()
    release()
    await admin.waitFor()
    await settle()
  }

  await open(`/login?redirect=${seed.paths.home}`, ['api_component'])
  await held()
  await page.locator('input[name="username"]').fill('typed while held')
  release()
  await edit.waitFor()
  await expectPath(page, seed.paths.home)
  await settle()

  await page.route(`${base}${seed.paths.home}`, route => route.continue({ headers: { ...route.request().headers(), 'x-nuxt-no-ssr': '1' } }))
  await open(seed.paths.home, ['api_component'])
  await held()
  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  release()
  await edit.waitFor()
  await settle()
})

test('121. an extension\'s list in its own order: a row is dragged by its handle or moved with the arrow keys, saved, undone and put back when the save fails, by touch on a phone too, and never opened by a drag', async ({ cwa: t }) => {
  const { page, base, settle, allowConsoleErrors } = t
  allowConsoleErrors(/422/)
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'accept,content-type,path,x-cwa-client-id,if-match', 'access-control-allow-methods': 'GET,PATCH' }
  const methods = ['Collection', 'Courier', 'Post', 'Pallet'].map((name, position) => ({ '@id': `/fixture/delivery_methods/${position}`, '@type': 'DeliveryMethod', '_metadata': { persisted: true }, name, position, 'price': 500 }))
  let refuse = false
  await page.route('**/fixture/delivery_methods**', async (route) => {
    const request = route.request()
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/ld+json', body: JSON.stringify(body), headers })
    if (request.resourceType() === 'document') {
      return route.fallback()
    }
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const method = methods.find(each => new URL(request.url()).pathname.endsWith(each['@id']))
    if (request.method() === 'PATCH') {
      if (refuse) {
        return json({ '@type': 'Error', 'detail': 'Post must stay first.' }, 422)
      }
      method.position = request.postDataJSON().position
    }
    return json(method ?? { '@id': '/fixture/delivery_methods', '@type': 'Collection', 'totalItems': methods.length, 'member': [...methods].sort((a, b) => a.position - b.position) })
  })
  const names = () => page.getByTestId('list-row-link').allTextContents()
  const stored = () => [...methods].sort((a, b) => a.position - b.position).map(({ name }) => name)
  const isOrder = async (...order) => {
    await expect.poll(names).toEqual(order)
    await expect.poll(stored).toEqual(order)
  }
  const handle = name => page.getByRole('button', { name: `Move ${name}`, exact: true })
  const centre = async (locator) => {
    const box = await locator.boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
  }
  const toast = text => page.locator('[data-toast-id]').filter({ hasText: text })
  const url = `${base}/_cwa/fixture/delivery`
  await page.goto(url)
  await handle('Collection').waitFor()
  await settle()

  const from = await centre(handle('Collection'))
  const over = await centre(page.getByTestId('list-row').nth(2))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(over.x, over.y + 10, { steps: 5 })
  const line = await centre(page.getByTestId('list-drop-line'))
  assert(Math.abs(line.y - over.box.y - over.box.height) < 8, `The drop line is at ${line.y}, the row ends at ${over.box.y + over.box.height}`)
  const row = await centre(page.getByTestId('list-table').getByTestId('list-row').first())
  const ghost = await centre(page.getByTestId('drag-ghost'))
  assert(Math.abs(ghost.box.width - row.box.width) < 1 && Math.abs(ghost.box.height - row.box.height) < 1, `The ghost is ${JSON.stringify(ghost.box)}, the row ${JSON.stringify(row.box)}`)
  assert(Math.abs(ghost.y - row.y - (over.y + 10 - from.y)) < 1 && Math.abs(ghost.x - row.x - (over.x - from.x)) < 1, `The ghost is at ${ghost.x}, ${ghost.y}, not at the point picked up`)
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/list-drag.png` })
  await page.mouse.up()
  await isOrder('Courier', 'Post', 'Collection', 'Pallet')
  assert(page.url().split('?')[0] === url, `The drag opened ${page.url()}`)
  await toast('Order changed').getByRole('button', { name: 'Undo' }).click()
  await isOrder('Collection', 'Courier', 'Post', 'Pallet')

  await handle('Pallet').focus()
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown']) {
    await page.keyboard.press(key)
  }
  await expect(handle('Pallet')).toBeFocused()
  await expect(page.getByTestId('list-announcer')).toHaveText('Pallet, position 2 of 4')
  await isOrder('Collection', 'Pallet', 'Courier', 'Post')
  await toast('Order changed').waitFor()

  refuse = true
  await page.keyboard.press('ArrowUp')
  await toast('The new order couldn\'t be saved.').getByText('Post must stay first.').waitFor()
  await isOrder('Collection', 'Pallet', 'Courier', 'Post')
  await settle()
  expect(await page.locator('[data-toast-id]').count(), 'One message for the failure').toBe(1)
  await expect(handle('Pallet')).toBeFocused()
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/list-failed.png` })
  refuse = false

  await page.getByRole('searchbox', { name: 'Search delivery methods' }).fill('p')
  await expect(page.getByTestId('list-row-handle')).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search delivery methods' }).fill('')
  await expect(page.getByTestId('list-row-handle')).toHaveCount(4)
  await settle()

  const cdp = await page.context().newCDPSession(page)
  await page.setViewportSize({ width: 390, height: 600 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await page.reload()
  await handle('Collection').waitFor()
  await settle()
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point.x, y: point.y }] : [] })
  const swipe = async (start, by) => {
    await touch('touchStart', start)
    for (let step = 1; step <= 8; step++) {
      await touch('touchMove', { x: start.x, y: start.y + by * step / 8 })
    }
  }
  const grip = await centre(handle('Collection'))
  assert(grip.box.width >= 44 && grip.box.height >= 44, `The handle is ${grip.box.width} by ${grip.box.height} on a touch screen`)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth)
  assert(wide <= 390, `The list is ${wide}px wide on a 390 phone`)
  await swipe(grip, 80)
  await page.getByTestId('list-drop-line').waitFor()
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/list-390.png` })
  await touch('touchEnd')
  await isOrder('Pallet', 'Collection', 'Courier', 'Post')
  assert(page.url().split('?')[0] === url, `The touch drag opened ${page.url()}`)
  await settle()

  const scrolled = await page.evaluate(() => window.scrollY)
  await swipe(await centre(page.getByTestId('list-row-link').first()), -120)
  await touch('touchEnd')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled)
  assert((await names())[0] === 'Pallet', 'Scrolling over the rows moved one')

  await page.getByTestId('list-row-link').first().click()
  await page.getByTestId('dialog').getByText('Pallet').first().waitFor()
})

test('122. the Dashboard\'s Needs attention panel appears above the cards without taking focus or widening the page, and its maintenance link opens that settings tab', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
  let release
  const released = new Promise((resolve) => {
    release = resolve
  })
  await answerDashboard(t, ['a', 'b'].map(name => ({ adapter: 'local', path: `${name}.png`, resource: `/component/images/${name}` })))
  await page.route('**/_/content_health', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ generatedAt: '2026-12-01T10:00:00.000000+00:00', componentGroups: [], componentPositions: [], components: [] }), headers }))
  await page.route('**/_/version', route => route.fulfill({ contentType: 'application/json', body: '{"version":"2.0.0"}', headers }))
  await page.route('**/_/site_config_parameters', async (route) => {
    await released
    const member = [['maintenanceModeEnabled', '1'], ['robotsText', 'User-agent: *\nDisallow: /']].map(([key, value]) => ({ '@id': `/_/site_config_parameters/${key}`, '@type': 'SiteConfigParameter', key, value }))
    await route.fulfill({ contentType: 'application/ld+json', body: JSON.stringify({ member }), headers })
  })
  await page.goto(`${base}/_cwa`)
  const panel = page.getByTestId('dashboard-attention')
  await panel.getByRole('link', { name: 'Review files', exact: true }).waitFor()
  const card = page.locator('main').getByRole('link', { name: 'Pages', exact: true })
  await card.focus()
  release()
  await panel.getByRole('link', { name: 'Open SEO settings', exact: true }).waitFor()
  await settle()
  await expect(card).toBeFocused()
  for (const width of [1280, 800, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await settle()
    const placed = await page.evaluate(() => {
      const box = document.querySelector('[data-testid="dashboard-attention"]').getBoundingClientRect()
      return { left: Math.round(box.left), bottom: box.bottom, title: Math.round(document.querySelector('h1').getBoundingClientRect().left), cards: [...document.querySelectorAll('h2')].find(found => found.textContent.trim() === 'Content').getBoundingClientRect().top, wide: document.documentElement.scrollWidth }
    })
    assert(placed.left === placed.title && placed.bottom <= placed.cards && placed.wide <= width, `At ${width}px the panel is at ${JSON.stringify(placed)}`)
    process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/cards-attention-${width}.png`, fullPage: true })
  }
  await panel.getByRole('link', { name: 'Open maintenance settings', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Maintenance', exact: true })).toHaveAttribute('aria-selected', 'true')
  await settle()
})

test('124. another admin publishes a draft that was already there when the page loaded: the live component is shown in its place', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  const draftText = 'Shared source component, unpublished'
  const draft = await t.api.patch(seed.iris.source, { html: `<p>${draftText}</p>` })
  t.api.track(draft['@id'])
  const position = await t.api.get(seed.positions.aSource)
  assert(position.component === draft['@id'], `The position names ${position.component}, not the draft`)
  await page.goto(`${base}${seed.paths.home}`)
  await page.getByText(texts.source, { exact: true }).waitFor()
  await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')
  await eventually(() => t.rehearsal.realtime.length > 0, 'This window never announced itself')
  await settle()

  const requested = []
  const publishedPosition = { ...position, component: seed.iris.source }
  await page.route(url => url.pathname.endsWith(seed.positions.aSource), async (route) => {
    if (route.request().method() !== 'GET') {
      return route.fallback()
    }
    requested.push(route.request().url())
    const response = await route.fetch()
    await route.fulfill({ response, json: publishedPosition })
  })
  const lastWrite = { clientId: 'b0f5bd0e-6d0c-4a5e-9d0f-0d3f6a1c2b77', userId: '/_api/users/other', at: new Date().toISOString() }
  const live = { '@id': seed.iris.source, '@type': draft['@type'], 'html': draft.html, 'componentGroups': [], 'componentPositions': [seed.positions.aSource], '_metadata': { persisted: true, publishable: { published: true } } }
  t.publish(live)
  t.publish({ ...live, _metadata: { ...live._metadata, lastWrite } })
  t.publish(publishedPosition)
  t.publish({ ...publishedPosition, _metadata: { ...publishedPosition._metadata, lastWrite } })
  t.publish({ '@id': draft['@id'] })
  t.publish({ '@id': draft['@id'], '_metadata': { deleted: true, lastWrite } })

  await eventually(() => requested.length, 'The position was not re-fetched')
  await settle()
  await expect(page.getByText(draftText, { exact: true })).toBeVisible()
})

async function answerAssistants(t, answers) {
  const { page, base } = t
  const calls = []
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE' }
  await page.route(/\/_api\/_\/assistant_/, async (route) => {
    const request = route.request()
    const method = request.method()
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const path = new URL(request.url()).pathname.replace(`${apiPrefix}/_/assistant_`, '')
    const body = request.postDataJSON()
    calls.push({ method, path, body, type: request.headers()['content-type'] })
    const [status, answer] = answers(method, path, body)
    await route.fulfill({ status, headers, contentType: 'application/json', body: answer ? JSON.stringify(answer) : '' })
  })
  return { calls, writes: () => calls.filter(({ method }) => method !== 'GET') }
}

async function answerTwoFactor(t, answers) {
  const { page, base } = t
  const calls = []
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id', 'access-control-allow-methods': 'GET,POST' }
  await page.route(url => url.pathname === `${apiPrefix}/2fa` || url.pathname.startsWith(`${apiPrefix}/2fa/`) || url.pathname === `${apiPrefix}/login`, async (route) => {
    const request = route.request()
    const method = request.method()
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const path = new URL(request.url()).pathname.replace(apiPrefix, '')
    const body = request.postData() ? request.postDataJSON() : undefined
    calls.push({ method, path, body })
    const [status, answer, extra = {}] = answers(method, path, body)
    await route.fulfill({ status, headers: { ...headers, ...extra }, contentType: 'application/json', body: answer ? JSON.stringify(answer) : '' })
  })
  return { calls, posts: () => calls.filter(({ method }) => method === 'POST') }
}

async function meWith(t, extra, signedIn = () => true) {
  const { page, base } = t
  await page.route(`**${apiPrefix}/me`, async (route) => {
    if (!signedIn()) {
      return route.fulfill({ status: 401, headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, contentType: 'application/json', body: '{}' })
    }
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), ...extra } })
  })
}

async function twoFactorShot(page, name) {
  if (!process.env.TWO_FACTOR_SHOTS) {
    return
  }
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))))
  await page.screenshot({ path: `${process.env.TWO_FACTOR_SHOTS}/${name}.png`, fullPage: true })
}

async function atPhoneWidth(page, name) {
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, `${name} is wider than a phone`)
  await twoFactorShot(page, `${name}-phone`)
  await page.setViewportSize({ width: 1280, height: 900 })
}

const CODE_REQUIRED = '3c9a6a40-5f7e-4f4b-9d1e-2f6c1d0b8a17'
const TWO_FACTOR_ON = { enabled: true, methods: ['totp', 'passkey', 'recovery'], required: false, recoveryCodesRemaining: 2, passkeysAvailable: true, passkeys: [{ id: 'pk-1', name: 'Work laptop', createdAt: '2026-12-01T10:00:00+00:00', lastUsedAt: '2026-12-08T09:30:00+00:00' }, { id: 'pk-2', name: 'Phone', createdAt: '2026-12-05T10:00:00+00:00', lastUsedAt: null }], trustedDeviceDays: 30 }
const TOTP_URI = 'otpauth://totp/CWA:admin?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=CWA'

async function assistantShot(page, name) {
  if (!process.env.ASSISTANT_SHOTS) {
    return
  }
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))))
  await page.screenshot({ path: `${process.env.ASSISTANT_SHOTS}/${name}.png`, fullPage: true })
}

test('126. the page where an assistant is allowed cannot be framed, asks nobody else anything, allows nothing on Enter, and goes back once with the answer and no referrer; signed out it comes back after login, and from another page it loads with its own headers', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/frame-ancestors/, /^Failed to load resource: the server responded with a status of (401|404|422)/)
  const callback = 'https://assistant.example/callback?code=1'
  const pending = { id: 'abc', status: 'pending', clientName: 'Example Assistant', clientHost: 'assistant.example', redirectHost: 'assistant.example', redirectUri: 'https://assistant.example/oauth/callback?connector=cwa', permissions: ['content:read', 'content:draft'], liveChangesOffered: true, expiresAt: '2026-12-08T12:00:00+00:00', csrfToken: 'token' }
  const { writes } = await answerAssistants(t, (method, path, body) => {
    if (method === 'POST') {
      if (body.csrfToken !== 'token') {
        return [403, { title: 'An error occurred', status: 403, detail: 'The csrfToken is not valid.', reason: 'csrf' }]
      }
      return body.liveChanges && body.password !== 'admin' ? [422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }] : [200, { redirectUrl: callback }]
    }
    return path.endsWith('/abc') ? [200, pending] : path.endsWith('/refused') ? [200, { id: 'refused', status: 'host_not_allowed', redirectHost: 'unknown.example' }] : [404]
  })
  const hosts = new Set()
  page.on('request', request => hosts.add(new URL(request.url()).hostname))
  const url = `${base}/_cwa/connect?request=abc`
  const allow = page.getByRole('button', { name: 'Allow', exact: true })
  const isGuarded = response => (response.headers()['content-security-policy'] ?? '').split(/[,\n]/).map(value => value.trim()).includes('frame-ancestors \'none\'') && response.headers()['cache-control'] === 'private, no-store' && response.headers()['referrer-policy'] === 'no-referrer'

  await page.setViewportSize({ width: 1280, height: 900 })
  assert(isGuarded(await page.goto(url)), 'The page is served without its headers')
  await allow.waitFor()
  await settle()
  assert([...hosts].every(host => ['127.0.0.1', ''].includes(host)), `The page asked ${[...hosts].join(', ')}`)
  assert(await page.getByRole('button', { name: 'Edit', exact: true }).count() === 0 && await page.getByRole('link').count() === 0, 'The page has the admin header or a link')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Space')
  await settle()
  assert(writes().length === 0, `A key as the page opened sent ${JSON.stringify(writes())}`)
  await assistantShot(page, 'assistant-allow')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'The page is wider than a phone')
  await assistantShot(page, 'assistant-allow-phone')
  await page.setViewportSize({ width: 1280, height: 900 })

  let referrer
  await page.route('https://assistant.example/**', (route) => {
    referrer = route.request().headers().referer
    return route.fulfill({ contentType: 'text/html', body: '<p>Connected</p>' })
  })
  await expect(page.getByTestId('assistant-redirect-uri')).toHaveText('https://assistant.example/oauth/callback?connector=cwa')
  const live = page.getByRole('switch', { name: 'Let it make live changes', exact: true })
  await expect(live).toHaveAttribute('aria-checked', 'false')
  const dialog = page.getByRole('alertdialog')
  const password = dialog.getByLabel('Your current password', { exact: true })
  await live.click()
  await expect(password).toBeFocused()
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  await expect(dialog).toContainText('It can never delete anything.')
  await dialog.getByRole('button', { name: 'Keep it off', exact: true }).click()
  await expect(live).toHaveAttribute('aria-checked', 'false')
  await live.click()
  await password.fill('wrong')
  await settle()
  await assistantShot(page, 'live-allow-confirm')
  await dialog.getByRole('button', { name: 'Turn on live changes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(live).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('assistant-permissions')).toContainText('Make live changes')
  await settle()
  await assistantShot(page, 'live-allow-on')
  await eventually(async () => {
    await allow.click({ timeout: 1000 }).catch(() => undefined)
    return writes().length
  }, 'Allow sent nothing')
  await expect(dialog.getByTestId('confirm-password-error')).toHaveText('The password is not correct.')
  await expect(password).toHaveValue('')
  await settle()
  await assistantShot(page, 'live-allow-wrong-password')
  await password.fill('admin')
  await password.press('Enter')
  await page.getByText('Connected', { exact: true }).waitFor()
  expect(page.url()).toBe(callback)
  expect(writes()).toEqual([
    { method: 'POST', path: 'authorization_requests/abc/decision', body: { approved: true, csrfToken: 'token', liveChanges: true, password: 'wrong' }, type: 'application/json' },
    { method: 'POST', path: 'authorization_requests/abc/decision', body: { approved: true, csrfToken: 'token', liveChanges: true, password: 'admin' }, type: 'application/json' },
  ])
  assert(referrer === undefined, `The assistant was told ${referrer}`)

  await page.route('http://framer.example/**', route => route.fulfill({ contentType: 'text/html', body: `<iframe src="${url}"></iframe>` }))
  await page.goto('http://framer.example/')
  await eventually(() => page.frames().length === 2 && page.frames()[1].url().startsWith('chrome-error:'), 'The page opened in a frame')

  await page.goto(`${base}/_cwa/connect?request=gone`)
  await page.getByRole('heading', { name: 'This request can\'t be used', exact: true }).waitFor()
  await settle()
  await assistantShot(page, 'assistant-expired')
  await page.goto(`${base}/_cwa/connect?request=refused`)
  await page.getByRole('heading', { name: 'This assistant isn\'t on your list', exact: true }).waitFor()
  await settle()
  assert(await page.getByText('unknown.example').count() === 1 && await page.locator('a, button, input').count() === 0, 'The refused page offers a way on')
  await assistantShot(page, 'assistant-refused')

  const guarded = []
  page.on('response', response => response.request().isNavigationRequest() && new URL(response.url()).pathname === '/_cwa/connect' && guarded.push(isGuarded(response)))
  await page.goto(`${base}/login?redirect=${encodeURIComponent('/_cwa/connect?request=abc')}`)
  await allow.waitFor()
  await settle()
  expect(guarded).toEqual([true])
  expect(page.url()).toBe(url)

  let signedIn = false
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' }
  await page.route(`**${apiPrefix}/me`, route => signedIn ? route.fallback() : route.fulfill({ status: 401, headers, contentType: 'application/json', body: '{}' }))
  await page.route(`**${apiPrefix}/login`, (route) => {
    signedIn = route.request().method() === 'POST' || signedIn
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: '{}' })
  })
  await page.goto(url)
  await page.locator('input[name="username"]').fill('admin')
  await page.locator('input[type="password"]').fill('admin')
  await page.locator('input[type="password"]').press('Enter')
  await allow.waitFor()
  await settle()
  expect(page.url()).toBe(url)
  expect(writes()).toHaveLength(2)
})

test('127. My profile lists the connected assistants and the allowed hosts: a refused host shows why on its field, an added one can be removed, Disconnect asks first, and an admin who can\'t publish has the live changes switch off and disabled', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(refusedResource, /^Failed to load resource: the server responded with a status of 403/)
  let canPublish = true
  const connection = (id, clientName, host, lastUsedAt) => ({ '@id': `${apiPrefix}/_/assistant_connections/${id}`, clientName, 'clientHost': host, 'redirectHost': host, 'redirectUri': `https://${host}/callback`, 'permissions': ['content:read', 'content:draft'], 'liveChanges': false, 'createdAt': '2026-12-01T10:00:00+00:00', lastUsedAt })
  let connections = [connection(1, 'Example Assistant', 'assistant.example', '2026-12-08T09:30:00+00:00'), connection(2, 'Writing Helper', 'helper.example', null)]
  let allowedHosts = [{ '@id': null, 'host': 'assistant.example', 'builtIn': true }, { '@id': `${apiPrefix}/_/assistant_allowed_hosts/1`, 'host': 'helper.example', 'builtIn': false }]
  const { writes } = await answerAssistants(t, (method, path, body) => {
    if (method === 'GET') {
      return [200, { '@id': `${apiPrefix}/_/assistant_connections`, '@type': 'AssistantConnections', 'endpoint': 'https://site.example/_api/mcp', 'csrfToken': 'list', 'liveChangesOffered': true, connections, allowedHosts }]
    }
    if (method !== 'GET' && method !== 'DELETE' && body.csrfToken !== 'list') {
      return [403, { title: 'An error occurred', status: 403, detail: 'The csrfToken is not valid.', reason: 'csrf' }]
    }
    if (method === 'PATCH') {
      if (body.liveChanges && !canPublish) {
        return [403, { title: 'An error occurred', status: 403, detail: 'Only an admin who can publish can let an assistant make live changes.', reason: 'cannot_publish' }]
      }
      if (body.liveChanges && body.password !== 'admin') {
        return [422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }]
      }
      connections = connections.map(other => other['@id'].endsWith(path) ? { ...other, liveChanges: body.liveChanges, permissions: body.liveChanges ? ['content:read', 'content:draft', 'content:live'] : ['content:read', 'content:draft'] } : other)
      return [200, connections.find(other => other['@id'].endsWith(path))]
    }
    if (method === 'POST') {
      if (body.host.includes('/')) {
        return [422, { violations: [{ propertyPath: 'host', message: 'Enter only the host, such as assistant.example.' }] }]
      }
      const added = { '@id': `${apiPrefix}/_/assistant_allowed_hosts/2`, 'host': body.host, 'builtIn': false }
      allowedHosts = [...allowedHosts, added]
      return [201, added]
    }
    const removed = allowedHosts.find(host => host['@id']?.endsWith(path))
    allowedHosts = allowedHosts.filter(host => host !== removed)
    connections = connections.filter(({ '@id': iri, redirectHost }) => !iri.endsWith(path) && redirectHost !== removed?.host)
    return [204]
  })
  t.allowConsoleErrors(notFoundResource)
  await answerTwoFactor(t, () => [404, { title: 'An error occurred', status: 404, detail: 'Not Found' }])
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/account?host=scam.example#assistants`)
  await expect(page.getByRole('tab', { name: 'Assistants', exact: true })).toHaveAttribute('aria-selected', 'true')
  const field = page.getByLabel('Add an address', { exact: true })
  await expect(field).toHaveValue('')
  await settle()
  await assistantShot(page, 'assistant-profile')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'My profile is wider than a phone')
  await assistantShot(page, 'assistant-profile-phone')
  await page.setViewportSize({ width: 1280, height: 900 })

  const live = page.getByRole('switch', { name: 'Live changes for Example Assistant at assistant.example', exact: true })
  const dialog = page.getByRole('alertdialog')
  const password = dialog.getByLabel('Your current password', { exact: true })
  await expect(live).toHaveAttribute('aria-checked', 'false')
  await live.click()
  await password.fill('wrong')
  await dialog.getByRole('button', { name: 'Turn on live changes', exact: true }).click()
  await expect(dialog.getByTestId('confirm-password-error')).toHaveText('The password is not correct.')
  await settle()
  await assistantShot(page, 'live-row-wrong-password')
  await password.fill('admin')
  await dialog.getByRole('button', { name: 'Turn on live changes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(live).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('assistant-row').first()).toContainText('Can make live changes')
  await settle()
  await assistantShot(page, 'live-row-on')
  await live.click()
  await expect(live).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('assistant-row').first()).not.toContainText('Can make live changes')
  await settle()
  await assistantShot(page, 'live-row-off')
  expect(writes().map(({ method, path, body, type }) => [method, path, body, type])).toEqual([
    ['PATCH', 'connections/1', { csrfToken: 'list', liveChanges: true, password: 'wrong' }, 'application/json'],
    ['PATCH', 'connections/1', { csrfToken: 'list', liveChanges: true, password: 'admin' }, 'application/json'],
    ['PATCH', 'connections/1', { csrfToken: 'list', liveChanges: false }, 'application/json'],
  ])

  canPublish = false
  await page.getByRole('switch', { name: 'Live changes for Writing Helper at helper.example', exact: true }).click()
  await password.fill('admin')
  await dialog.getByRole('button', { name: 'Turn on live changes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Your account can\'t publish, so it can\'t give an assistant live changes.', { exact: true })).toBeVisible()
  const refused = page.getByRole('switch', { name: 'Live changes for Writing Helper at helper.example', exact: true })
  await expect(refused).toHaveAttribute('aria-checked', 'false')
  await expect(refused).toBeDisabled()
  await settle()
  await assistantShot(page, 'live-row-cannot-publish')
  expect(writes().at(-1).body).toEqual({ csrfToken: 'list', liveChanges: true, password: 'admin' })

  await field.fill('https://new.example/')
  await field.press('Enter')
  await expect(page.getByTestId('field-error')).toContainText('Enter only the host')
  await field.fill('new.example')
  await page.getByTestId('add-allowed-host').click()
  await page.getByRole('button', { name: 'Remove new.example', exact: true }).waitFor()
  await expect(field).toHaveValue('')

  await page.getByRole('button', { name: 'Remove helper.example', exact: true }).click()
  await expect(dialog).toContainText('This disconnects “Writing Helper” at once.')
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByTestId('assistant-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Disconnect Example Assistant at assistant.example', exact: true }).click()
  await dialog.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await page.getByText('No assistants are connected.', { exact: true }).waitFor()
  await settle()
  expect(writes().map(({ method, path }) => `${method} ${path}`).slice(4)).toEqual(['POST allowed_hosts', 'POST allowed_hosts', 'DELETE allowed_hosts/1', 'DELETE connections/1'])
  expect(writes()[5].body).toEqual({ host: 'new.example', csrfToken: 'list' })
})

test('128. Site settings\' History tab lists every version with its filters in the address, opens one below its line to show what changed, and restores it after showing what would change and asking, as a new version at the top', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id', 'access-control-allow-methods': 'GET,POST' }
  const version = (id, overrides) => ({ '@id': `${apiPrefix}/_/change_history_entries/${id}`, id, 'resource': `${apiPrefix}/component/html_contents/1`, 'resourceType': 'HtmlContent', 'kind': 'update', 'label': 'Welcome text', 'user': { '@id': `${apiPrefix}/users/1`, 'username': 'admin' }, 'agent': null, 'changeCount': 1, 'createdAt': '2026-12-01T10:00:00+00:00', 'modifiedAt': '2026-12-01T10:00:00+00:00', 'before': {}, 'after': {}, 'restoredFrom': null, 'canRestore': true, ...overrides })
  const edited = version('3', { createdAt: '2026-12-02T09:20:00+00:00', modifiedAt: '2026-12-02T09:30:00+00:00', changeCount: 3, before: { html: `<p>Welcome to our site. ${'We make things. '.repeat(12)}</p>` }, after: { html: '<p>Welcome to the new site.</p><p>Read on.</p>' } })
  let entries = [
    edited,
    version('2', { kind: 'publish', resource: `${apiPrefix}/_/pages/1`, resourceType: 'Page', label: 'Home', user: { '@id': `${apiPrefix}/users/2`, 'username': 'alice' }, agent: { id: 'c1', name: 'Claude' }, before: { publishedAt: null }, after: { publishedAt: '2026-12-01T11:00:00+00:00' } }),
    version('1', { kind: 'reorder', resource: `${apiPrefix}/_/component_groups/1`, resourceType: 'ComponentGroup', label: 'primary', before: { componentPositions: [`${apiPrefix}/_/component_positions/1`, `${apiPrefix}/_/component_positions/2`] }, after: { componentPositions: [`${apiPrefix}/_/component_positions/2`, `${apiPrefix}/_/component_positions/1`] } }),
  ]
  const answered = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
  await page.route('**/_/content_health', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ generatedAt: '2026-12-01T10:00:00.000000+00:00', componentGroups: [], componentPositions: [], components: [] }), headers: answered }))
  await page.route('**/_/uploadable_health', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ generatedAt: '2026-12-01T10:00:00.000000+00:00', orphanedFiles: [], missingFiles: [] }), headers: answered }))
  await page.route('**/_/version', route => route.fulfill({ contentType: 'application/json', body: '{"version":"2.0.0"}', headers: answered }))
  await page.route('**/component/html_contents/1/usage', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ total: 2, positionCount: 2, pageDataCount: 0 }), headers: answered }))
  const reads = []
  const posts = []
  await page.route(/\/_api\/_\/change_history_entries/, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const answer = body => route.fulfill({ status: 200, headers, contentType: 'application/ld+json', body: JSON.stringify(body) })
    if (url.pathname.endsWith('/restore')) {
      if (request.method() === 'POST') {
        posts.push([url.pathname, request.postDataJSON()])
        const restored = version('4', { kind: 'restore', createdAt: '2026-12-02T10:00:00+00:00', modifiedAt: '2026-12-02T10:00:00+00:00', before: edited.after, after: edited.before, restoredFrom: { id: '3', createdAt: edited.modifiedAt } })
        entries = [restored, ...entries]
        return answer({ result: 'draft', entry: restored, resource: null })
      }
      return answer({ changes: { html: { now: edited.after.html, restored: edited.before.html }, legacy: { now: null, restored: null, restorable: false, reason: 'removed' } }, result: 'draft' })
    }
    const query = Object.fromEntries(url.searchParams)
    reads.push(query)
    const shown = entries.filter(entry => (!query.kind || entry.kind === query.kind) && (!query.q || `${entry.label} ${entry.user?.username}`.toLowerCase().includes(query.q.toLowerCase())))
    return answer({ '@id': `${apiPrefix}/_/change_history_entries`, '@type': 'ChangeHistory', 'totalItems': shown.length, 'itemsPerPage': 30, 'page': 1, 'entries': shown })
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/settings#history`)
  const list = page.getByTestId('change-history')
  await expect(list.getByTestId('log-list-line')).toHaveCount(3)
  await expect(list.getByTestId('log-list-line').nth(1)).toContainText('Home · by Claude, alice\'s assistant')
  await expect(list.getByTestId('log-list-line').nth(1)).toContainText('Assistant')
  await settle()
  await assistantShot(page, 'history-list')

  await list.getByLabel('Search changes', { exact: true }).fill('nobody')
  await expect(page).toHaveURL(/\?q=nobody#history$/)
  await expect(list.getByTestId('log-list-empty')).toHaveText('No changes match these filters.')
  await settle()
  await assistantShot(page, 'history-filtered-empty')
  await list.getByTestId('history-clear-filters').click()
  await expect(page).toHaveURL(/\/_cwa\/settings#history$/)
  await list.getByTestId('day-range-trigger').click()
  await expect(page.getByTestId('day-range-popover')).toBeVisible()
  await settle()
  await assistantShot(page, 'history-filters')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-range-popover')).toHaveCount(0)

  await list.getByTestId('log-list-line').first().click()
  const detail = list.getByTestId('log-list-detail')
  await expect(page.getByTestId('dialog')).toHaveCount(0)
  await expect(detail.getByTestId('history-entry-name')).toHaveText('Welcome text')
  await expect(detail.getByTestId('history-entry-change')).toContainText('Welcome to the new site.')
  await settle()
  await assistantShot(page, 'history-detail')
  await detail.getByTestId('history-open-restore').click()
  await expect(detail.getByTestId('history-preview-change')).toHaveCount(2)
  await expect(detail.getByTestId('history-preview-unrestorable')).toHaveText('Can\'t be restored: this field no longer exists.')
  await expect(detail.getByRole('heading', { name: 'Restore this version?', exact: true })).toBeFocused()
  await settle()
  await assistantShot(page, 'history-preview')
  await detail.getByTestId('history-restore').click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('Restore this version of “Welcome text”?')
  await expect(confirm).toContainText('This is used in 2 places. Restoring changes it in all of them.')
  await settle()
  await assistantShot(page, 'history-confirm')
  await confirm.getByRole('button', { name: 'Restore this version', exact: true }).click()
  await expect(detail).toHaveCount(0)
  await expect(list.getByRole('group', { name: 'Changes', exact: true })).toBeFocused()
  await expect(list.getByTestId('log-list-line').first()).toContainText('Welcome text · from 2 Dec 2026, 09:30 · by admin')
  expect(posts).toEqual([[`${apiPrefix}/_/change_history_entries/3/restore`, {}]])
  expect(reads.at(-1)).toEqual({})
  await settle()
  await assistantShot(page, 'history-restored')

  await page.setViewportSize({ width: 390, height: 844 })
  await settle()
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'The History tab is wider than a phone')
  await assistantShot(page, 'history-phone')
  await list.getByTestId('log-list-line').first().click()
  await expect(detail.getByTestId('history-entry-restored-from')).toBeVisible()
  await settle()
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'An open History line is wider than a phone')
  await assistantShot(page, 'history-restore-entry-phone')
  await detail.getByTestId('history-open-restore').click()
  await expect(detail.getByTestId('history-preview-change')).toHaveCount(2)
  await settle()
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'An open History preview is wider than a phone')
  await assistantShot(page, 'history-preview-phone')
  await page.keyboard.press('Escape')
  await expect(detail.getByTestId('history-open-restore')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
  await expect(list.getByTestId('log-list-line').first()).toBeFocused()
})

test('125. another admin in the text you are editing has one name tag, clear of your outline and not dimmed, then a dot, and on another component their outline as before', async ({ cwa: t }) => {
  const { page, seed } = t
  const live = (await t.api.create('/component/html_contents', { html: '<p>Co-edited live text</p>', publishedAt: 'now' }))['@id']
  const position = (await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: live }))['@id']
  await page.setViewportSize({ width: 390, height: 900 })
  await openEditMode(t)
  await editorParagraph(page, 'Co-edited live text').waitFor()
  await eventually(() => t.rehearsal.mercureSubscriptions > 0, 'Mercure was never subscribed to')
  await page.addStyleTag({ content: 'body { padding-bottom: 1500px }' })
  await select(page, 'Co-edited live text')
  await stateCreated(t)
  await eventually(() => yjsSent(t, live).length > 0, 'The editor never joined over Yjs')

  const shot = name => process.env.FONT_SHOTS && page.screenshot({ path: `${process.env.FONT_SHOTS}/tags-${name}.png` })
  const peer = peerPresence(t, { key: '1', name: 'Pat Peer', page: seed.iris.pageA })
  const editing = { v: 1, page: seed.iris.pageA, state: 'editing', component: live, componentPosition: position, field: 'html' }
  t.publish({ ...peer, data: editing })
  const marks = page.getByTestId('selected-peers')
  await marks.getByTestId('peer-flag').waitFor()
  const peerDoc = await peerDocument(t, live)
  const caret = Y.createRelativePositionFromTypeIndex(firstText(peerDoc), 9)
  t.publish(realtimeEvent(t, { key: '1', name: 'Pat Peer', event: 'yjs:html', iri: live, data: { id: peerDoc.clientID, sv: base64(Y.encodeStateVector(peerDoc)), ds: 0, cursor: { anchor: caret, head: caret } } }))
  const cursor = page.locator('.ProseMirror [data-remote-cursor]')
  await cursor.waitFor()
  const label = cursor.locator('span')
  await expect(cursor).toHaveAttribute('data-cwa-caret-label', 'none')
  await expect(label).toBeHidden()

  const measure = () => page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = '* { pointer-events: auto !important }'
    document.head.append(style)
    const box = (element) => {
      const { top, left, right, bottom } = element.getBoundingClientRect()
      const onTop = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
      return { top, left, right, bottom, onTop: onTop === element, inHeader: !!onTop?.closest('[data-cwa-sticky]') }
    }
    const found = {
      flag: box(document.querySelector('[data-testid="selected-peers"] [data-testid="peer-flag"]')),
      dots: [...document.querySelectorAll('[data-testid="peer-dot"]')].map(box),
      component: box(document.querySelector('[data-cwa-peers="selected"]')),
      outline: box(document.querySelector('[data-testid="focus-outline"]')),
      header: box(document.querySelector('[data-cwa-sticky]')),
      outlines: document.querySelectorAll('[data-testid="peer-outline"]').length,
      fieldFlags: [...document.querySelectorAll('.ProseMirror')].flatMap(editor => [...editor.closest('article').querySelectorAll('[data-testid="field-presence-flag"]')]).filter(flag => flag.checkVisibility()).length,
      width: document.documentElement.scrollWidth,
    }
    const marks = document.querySelector('[data-testid="selected-peers"]')
    marks.style.display = 'none'
    found.widened = found.width - document.documentElement.scrollWidth
    marks.style.display = ''
    style.remove()
    return found
  })

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await eventually(() => page.evaluate((tucked) => {
      const header = document.querySelector('[data-testid="header-bar"]')
      return (header.getBoundingClientRect().bottom <= 0) === tucked && !header.getAnimations().length
    }, width < 640), `At ${width}px the header never settled`)
    for (const top of [180, 76]) {
      const lands = await page.evaluate(async (wanted) => {
        const now = document.querySelector('[data-cwa-peers="selected"]').getBoundingClientRect().top
        const by = Math.round(now - wanted)
        const to = Math.max(0, Math.min(window.scrollY + by, document.documentElement.scrollHeight - window.innerHeight))
        const landing = now - (to - window.scrollY)
        if (Math.round(to) === Math.round(window.scrollY)) {
          return landing
        }
        const scrolled = new Promise(resolve => window.addEventListener('scroll', resolve, { once: true, capture: true }))
        window.scrollBy(0, by)
        await scrolled
        return landing
      }, top)
      const at = await eventually(async () => {
        const now = await measure()
        return Math.abs(now.component.top - lands) < 2 && Math.abs(now.outline.top - now.component.top) < 1 && Math.abs(now.outline.right - now.component.right) < 1 && now.dots[0]?.onTop && now.flag.onTop && now
      }, `At ${width}px with the component at ${top} the tag or dot is covered (it should land at ${lands}): ${JSON.stringify(await measure())}`)
      const says = `At ${width}px with the component at ${top}: ${JSON.stringify(at)}`
      assert(at.outlines === 0 && at.fieldFlags === 0 && at.dots.length === 1, says)
      assert(top === 180 ? at.flag.bottom <= at.outline.top - 7 : at.flag.top >= at.outline.top, says)
      assert(at.flag.top >= at.header.bottom && at.dots[0].top >= at.header.bottom, says)
      assert(at.flag.left >= at.dots[0].right || at.flag.bottom <= at.dots[0].top, says)
      assert(at.flag.right <= width && at.widened === 0, says)
      await shot(`${width}-${top}`)
    }
  }

  await page.evaluate(() => window.scrollTo(0, 0))
  t.publish({ ...peer, data: { ...editing, state: 'selected' } })
  t.publish({ ...peer, data: editing })
  const flag = marks.getByTestId('peer-flag')
  await expect(flag).toHaveText('Pat Peer is editing')
  await expect(flag).toHaveCSS('opacity', '1')
  await shot('selected')
  await page.mouse.move(5, 500)
  await expect(flag).toHaveCSS('opacity', '0')
  await expect(page.getByTestId('peer-dot')).toHaveCount(1)
  assert((await measure()).dots[0].onTop, 'The dot is covered once the tag has faded')
  await shot('faded')
  await editorParagraph(page, 'live text').hover()
  await expect(flag).toHaveCSS('opacity', '1')

  await editorParagraph(page, 'live text').click({ clickCount: 3 })
  await expect(marks).toHaveCount(0)
  await shot('text-menu')
  await placeCaret(page, 'live text', 'end')
  await expect(marks).toHaveCount(1)

  const light = await page.addStyleTag({ content: 'html, body, [data-cwa-page-area] { background: #fff !important } .prose * { color: #1c1917 !important }' })
  const text = firstText(peerDoc)
  let known = Y.encodeStateVector(peerDoc)
  const sendCaret = (at) => {
    const place = Y.createRelativePositionFromTypeIndex(text, at)
    t.publish(realtimeEvent(t, { key: '1', name: 'Pat Peer', event: 'yjs:html', iri: live, data: { id: peerDoc.clientID, sv: base64(Y.encodeStateVector(peerDoc)), ds: 0, update: base64(Y.encodeStateAsUpdate(peerDoc, known)), cursor: { anchor: place, head: place } } }))
    known = Y.encodeStateVector(peerDoc)
  }
  text.insert(text.length, ' that goes on for long enough to wrap over several lines'.repeat(8))
  for (const [at, place] of [[9, 'below'], [250, 'above']]) {
    sendCaret(at)
    await expect(cursor).toHaveAttribute('data-cwa-caret-label', place)
    await expect(label).toBeVisible()
    await expect(flag).toHaveCSS('opacity', '1')
    await expect.poll(async () => (await page.getByTestId('focus-outline').boundingBox()).height).toBeGreaterThan(60)
    const [labelBox, caretBox, flagBox, outlineBox] = await Promise.all([label, cursor, flag, page.getByTestId('focus-outline')].map(each => each.boundingBox()))
    const says = JSON.stringify({ place, labelBox, caretBox, flagBox, outlineBox })
    assert(place === 'below' ? labelBox.y >= caretBox.y + caretBox.height - 1 : labelBox.y + labelBox.height <= caretBox.y + 1, says)
    assert(labelBox.y >= outlineBox.y - 4 && labelBox.y + labelBox.height <= outlineBox.y + outlineBox.height + 4 && labelBox.y >= flagBox.y + flagBox.height, says)
    await shot(`lines-${place}`)
  }
  await light.evaluate(style => style.remove())
  sendCaret(100)
  for (const [width, place] of [[1280, 'below'], [390, 'above'], [1280, 'below']]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(cursor).toHaveAttribute('data-cwa-caret-label', place)
  }

  t.publish({ ...peer, data: { ...editing, component: seed.iris.pageAOther, componentPosition: seed.positions.aOther } })
  const outline = page.getByTestId('peer-outline')
  await expect(outline).toHaveCount(1)
  await expect(marks).toHaveCount(0)
  const other = page.locator('[data-cwa-peers=""]')
  await expect(other.getByTestId('field-presence')).toBeVisible()
  await expect(other.getByTestId('field-presence-flag')).toBeHidden()
  await expect(outline.getByTestId('peer-flag')).toHaveText('Pat Peer is editing')
  await shot('other')
  await t.settle()
})

test('129. after the password the login page asks for a code: a wrong code says so, too many locks it with no recovery code, Back starts again, and the right code with Trust this browser signs in and goes where it was asked', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (401|404|422|429)/)
  await page.context().clearCookies()
  let signedIn = false
  await meWith(t, {}, () => signedIn)
  await answerNoAssistants(t)
  const { posts } = await answerTwoFactor(t, (method, path, body) => {
    if (path === '/login') {
      return [200, { twoFactor: { methods: ['totp', 'passkey', 'recovery'], trustedDeviceDays: 30 } }]
    }
    if (path === '/2fa/verify') {
      if (body.code === '999999') {
        return [429, { title: 'An error occurred', status: 429, detail: 'Too many wrong two-factor codes. Sign-in is blocked until the time in the email we sent, or until an administrator resets two-factor sign-in.', reason: 'two_factor_locked', until: '2026-12-10T09:00:00+00:00' }, { 'Retry-After': '86400' }]
      }
      if (body.code !== '123456') {
        return [422, { violations: [{ propertyPath: 'code', code: CODE_REQUIRED, hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: 'That code is not valid. Enter the code your authenticator app shows now.' }] }]
      }
      signedIn = true
      return [204]
    }
    return [404]
  })
  const signIn = async () => {
    await page.locator('input[name="username"]').fill('admin')
    await page.locator('input[type="password"]').fill('admin')
    await page.locator('input[type="password"]').press('Enter')
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/login?redirect=${encodeURIComponent('/_cwa/account')}`)
  await signIn()
  const code = page.getByLabel('Authentication code', { exact: true })
  await expect(code).toBeVisible()
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code')
  await expect(code).toHaveAttribute('inputmode', 'numeric')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Confirm it\'s you')
  await expect(page.getByRole('switch', { name: 'Trust this browser for 30 days', exact: true })).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('button', { name: 'Use a recovery code', exact: true })).toBeVisible()
  await settle()
  await twoFactorShot(page, 'code-step')
  await atPhoneWidth(page, 'code-step')

  await code.fill('000000')
  await code.press('Enter')
  await expect(page.getByTestId('auth-error')).toHaveText('That code is not valid. Enter the code your authenticator app shows now.')
  await code.fill('999999')
  await code.press('Enter')
  await expect(page.getByTestId('auth-error')).toHaveText(/^Two-factor sign-in is blocked until .+\. An administrator can reset it sooner\.$/)
  await expect(code).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Use a recovery code', exact: true })).toHaveCount(0)
  await settle()
  await twoFactorShot(page, 'locked')
  await atPhoneWidth(page, 'locked')

  await page.getByTestId('two-factor-restart').click()
  await signIn()
  await code.fill('123456')
  await page.getByRole('switch', { name: 'Trust this browser for 30 days', exact: true }).click()
  await code.press('Enter')
  await page.getByRole('heading', { name: 'My profile' }).waitFor()
  await settle()
  expect(new URL(page.url()).pathname).toBe('/_cwa/account')
  expect(posts().filter(({ path }) => path === '/2fa/verify').map(({ body }) => body)).toEqual([{ code: '000000' }, { code: '999999' }, { code: '123456', trustDevice: true }])
})

test('130. an account that must have two-factor sign-in sets up an authenticator after the password, from a QR code or the key, then keeps its recovery codes before it signs in', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (401|403|404|422)/)
  await page.context().clearCookies()
  let signedIn = false
  await meWith(t, {}, () => signedIn)
  await answerNoAssistants(t)
  const { posts } = await answerTwoFactor(t, (method, path, body) => {
    if (path === '/login') {
      return [403, { title: 'An error occurred', status: 403, detail: 'Set up two-factor sign-in to continue.', reason: 'two_factor_enrolment_required' }]
    }
    if (path === '/2fa/totp') {
      return [200, { otpauthUri: TOTP_URI }]
    }
    if (path === '/2fa/totp/confirm') {
      if (body.code !== '123456') {
        return [422, { violations: [{ propertyPath: 'code', message: 'That code is not valid. Enter the code your authenticator app shows now.' }] }]
      }
      signedIn = true
      return [200, { recoveryCodes: ['7KQ2-M9XA', 'P4LD-2WVE', 'H8RT-6CNB', 'Z3FY-Q5JU', 'B9MS-K2GD', 'W6TE-R4XP', 'N2VC-8LHA', 'F5QJ-3YKM'] }]
    }
    return [404]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/login?redirect=${encodeURIComponent('/_cwa/account')}`)
  await page.locator('input[name="username"]').fill('admin')
  await page.locator('input[type="password"]').fill('admin')
  await page.locator('input[type="password"]').press('Enter')
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app', exact: true })).toBeVisible()
  await expect(page.getByTestId('totp-secret')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP')
  await settle()
  await twoFactorShot(page, 'enrolment-qr')
  await atPhoneWidth(page, 'enrolment-qr')
  const code = page.getByLabel('Code from the app', { exact: true })
  await code.fill('000000')
  await code.press('Enter')
  await expect(page.getByText('That code is not valid. Enter the code your authenticator app shows now.')).toBeVisible()
  await code.fill('123456')
  await code.press('Enter')
  await expect(page.getByTestId('recovery-code')).toHaveCount(8)
  await settle()
  await twoFactorShot(page, 'enrolment-recovery-codes')
  await atPhoneWidth(page, 'enrolment-recovery-codes')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download .txt', exact: true }).click()
  expect((await download).suggestedFilename()).toMatch(/^recovery-codes-127\.0\.0\.1-\d+\.txt$/)
  await page.getByRole('switch', { name: 'I\'ve saved my recovery codes', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('heading', { name: 'My profile' }).waitFor()
  await settle()
  expect(posts().map(({ path, body }) => [path, body])).toEqual([['/login', { username: 'admin', password: 'admin' }], ['/2fa/totp', {}], ['/2fa/totp/confirm', { code: '000000' }], ['/2fa/totp/confirm', { code: '123456' }]])
})

test('131. My profile\'s Sign-in security turns two-factor sign-in on with the password and a first code, makes new recovery codes and removes a passkey after the password and a code, and turning on live changes asks for the code the API wants', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (404|422)/)
  const connection = { '@id': `${apiPrefix}/_/assistant_connections/1`, 'clientName': 'Example Assistant', 'clientHost': 'assistant.example', 'redirectHost': 'assistant.example', 'redirectUri': 'https://assistant.example/callback', 'permissions': ['content:read', 'content:draft'], 'liveChanges': false, 'createdAt': '2026-12-01T10:00:00+00:00', 'lastUsedAt': null }
  const { writes } = await answerAssistants(t, (method, path, body) => {
    if (method === 'GET') {
      return [200, { endpoint: 'https://site.example/_api/mcp', csrfToken: 'list', liveChangesOffered: true, connections: [connection], allowedHosts: [] }]
    }
    if (body.twoFactorCode !== '123456') {
      return [422, { violations: [{ propertyPath: 'twoFactorCode', code: CODE_REQUIRED, hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: 'Confirm with a code from your authenticator app or a recovery code.' }] }]
    }
    return [200, { ...connection, liveChanges: true, permissions: [...connection.permissions, 'content:live'] }]
  })
  let status = { ...TWO_FACTOR_ON, enabled: false, methods: [], recoveryCodesRemaining: 0, passkeys: [] }
  const { posts } = await answerTwoFactor(t, (method, path, body) => {
    if (method === 'GET') {
      return [200, status]
    }
    if (path === '/2fa/totp') {
      return body?.password === 'admin' ? [200, { otpauthUri: TOTP_URI }] : [422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }]
    }
    if (path === '/2fa/totp/confirm') {
      status = TWO_FACTOR_ON
      return [200, { recoveryCodes: ['7KQ2-M9XA', 'P4LD-2WVE', 'H8RT-6CNB', 'Z3FY-Q5JU', 'B9MS-K2GD', 'W6TE-R4XP', 'N2VC-8LHA', 'F5QJ-3YKM'] }]
    }
    if (body?.code !== '123456') {
      return [422, { violations: [{ propertyPath: 'code', code: CODE_REQUIRED, hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: 'That code is not valid. Enter the code your authenticator app shows now, or a recovery code.' }] }]
    }
    if (path === '/2fa/recovery_codes') {
      status = { ...status, recoveryCodesRemaining: 8 }
      return [200, { recoveryCodes: ['Q1W2-E3R4', 'T5Y6-U7I8', 'O9P0-A1S2', 'D3F4-G5H6', 'J7K8-L9Z0', 'X1C2-V3B4', 'N5M6-Q7W8', 'E9R0-T1Y2'] }]
    }
    if (path === '/2fa/passkeys/pk-2/delete') {
      status = { ...status, passkeys: status.passkeys.filter(({ id }) => id !== 'pk-2') }
      return [204]
    }
    return [404]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/account#security`)
  await expect(page.getByRole('tab', { name: 'Sign-in security', exact: true })).toHaveAttribute('aria-selected', 'true')
  const dialog = page.getByRole('alertdialog')
  await page.getByTestId('two-factor-turn-on').click()
  const password = dialog.getByLabel('Your current password', { exact: true })
  await password.fill('wrong')
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog.getByTestId('confirm-password-error')).toHaveText('The password is not correct.')
  await password.fill('admin')
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app', exact: true })).toBeVisible()
  await settle()
  await twoFactorShot(page, 'profile-enrolment-qr')
  await page.getByLabel('Code from the app', { exact: true }).fill('123456')
  await page.getByTestId('two-factor-confirm').click()
  await expect(page.getByTestId('recovery-code')).toHaveCount(8)
  await expect(page.getByTestId('two-factor-state')).toContainText('On')
  await settle()
  await twoFactorShot(page, 'recovery-codes')
  await page.getByTestId('recovery-codes-done').click()
  await expect(page.getByTestId('recovery-codes-low')).toContainText('You\'re running out of recovery codes.')
  await expect(page.getByTestId('passkey-row')).toHaveCount(2)
  await settle()
  await twoFactorShot(page, 'passkeys')
  await atPhoneWidth(page, 'passkeys')

  await page.getByTestId('recovery-codes-regenerate').click()
  const confirmCode = dialog.getByTestId('confirm-code')
  await expect(confirmCode).toBeVisible()
  await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
  await confirmCode.fill('000000')
  await dialog.getByRole('button', { name: 'Make new codes', exact: true }).click()
  await expect(dialog.getByTestId('confirm-code-error')).toHaveText('That code is not valid. Enter the code your authenticator app shows now, or a recovery code.')
  await settle()
  await twoFactorShot(page, 'step-up-prompt')
  await confirmCode.fill('123456')
  await dialog.getByRole('button', { name: 'Make new codes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('recovery-code').first()).toHaveText('Q1W2-E3R4')
  await page.getByTestId('recovery-codes-done').click()

  await page.getByRole('button', { name: 'Remove the passkey Phone', exact: true }).click()
  await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
  await confirmCode.fill('123456')
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByTestId('passkey-row')).toHaveCount(1)
  expect(posts().map(({ path, body }) => [path, body])).toEqual([
    ['/2fa/totp', { password: 'wrong' }],
    ['/2fa/totp', { password: 'admin' }],
    ['/2fa/totp/confirm', { code: '123456' }],
    ['/2fa/recovery_codes', { password: 'admin', code: '000000' }],
    ['/2fa/recovery_codes', { password: 'admin', code: '123456' }],
    ['/2fa/passkeys/pk-2/delete', { password: 'admin', code: '123456' }],
  ])

  await page.goto(`${base}/_cwa/account#assistants`)
  const live = page.getByRole('switch', { name: 'Live changes for Example Assistant at assistant.example', exact: true })
  await live.click()
  await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
  await dialog.getByRole('button', { name: 'Turn on live changes', exact: true }).click()
  await expect(dialog.getByTestId('confirm-code-error')).toHaveText('Confirm with a code from your authenticator app or a recovery code.')
  await expect(confirmCode).toBeFocused()
  await expect(dialog.getByLabel('Your current password', { exact: true })).toHaveValue('admin')
  await settle()
  await twoFactorShot(page, 'step-up-live-changes')
  await atPhoneWidth(page, 'step-up-live-changes')
  await confirmCode.fill('123456')
  await dialog.getByRole('button', { name: 'Turn on live changes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(live).toHaveAttribute('aria-checked', 'true')
  expect(writes().map(({ body }) => body)).toEqual([
    { csrfToken: 'list', liveChanges: true, password: 'admin' },
    { csrfToken: 'list', liveChanges: true, password: 'admin', twoFactorCode: '123456' },
  ])
})

test('132. a user admin sees a user\'s two-factor sign-in in the user dialog and can reset it after a danger confirm that says what happens', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const user = { '@id': `${apiPrefix}/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10`, '@type': 'User', 'username': 'pat', 'emailAddress': 'pat@example.com', 'emailAddressVerified': true, 'enabled': true, 'roles': ['ROLE_CMS_ADMIN', 'ROLE_USER'], 'createdAt': '2026-11-01T10:00:00+00:00', 'updatedAt': '2026-12-01T10:00:00+00:00', 'twoFactorEnabled': true, 'twoFactorMethods': ['totp', 'passkey', 'recovery'], '_metadata': { persisted: true } }
  let reset = false
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
  await page.route(url => url.pathname.startsWith(`${apiPrefix}/users`), route => route.fulfill({
    headers,
    contentType: 'application/ld+json',
    body: JSON.stringify(new URL(route.request().url()).pathname === user['@id'] ? { ...user, ...(reset ? { twoFactorEnabled: false, twoFactorMethods: [] } : {}) } : { '@id': `${apiPrefix}/users`, 'member': [user], 'totalItems': 1 }),
  }))
  const { posts } = await answerTwoFactor(t, () => {
    reset = true
    return [204]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/users/${encodeURIComponent(user['@id'])}`)
  const section = page.getByTestId('user-two-factor')
  await expect(page.getByTestId('user-two-factor-state')).toContainText('Authenticator app, Passkeys, Recovery codes')
  await section.scrollIntoViewIfNeeded()
  await settle()
  await twoFactorShot(page, 'user-admin-two-factor')
  await page.getByTestId('user-two-factor-reset').click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Reset two-factor sign-in for “pat”?')
  await expect(dialog).toContainText('They get an email saying it was reset.')
  await settle()
  await twoFactorShot(page, 'user-admin-reset')
  await atPhoneWidth(page, 'user-admin-reset')
  await dialog.getByRole('button', { name: 'Reset two-factor sign-in', exact: true }).click()
  await expect(page.getByTestId('user-two-factor-state')).toContainText('Off')
  expect(posts().map(({ path }) => path)).toEqual(['/2fa/reset/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10'])
})

const SSO_PROVIDERS = [
  { id: 'google', name: 'Google', preset: 'google' },
  { id: 'microsoft', name: 'Microsoft', preset: 'microsoft' },
  { id: 'github', name: 'GitHub', preset: 'github' },
  { id: 'acme', name: 'Acme sign-in', preset: 'oidc' },
]
const LAST_WAY_TO_SIGN_IN = '8e3b6a2c-4d1f-4c7e-9b5a-2f0e6d7c1a94'

async function answerSso(t, answers) {
  const { page, base } = t
  const calls = []
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id', 'access-control-allow-methods': 'GET,POST' }
  await page.route(url => url.pathname.startsWith(`${apiPrefix}/sso/`), async (route) => {
    const request = route.request()
    const method = request.method()
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const url = new URL(request.url())
    const path = url.pathname.replace(apiPrefix, '')
    if (path === '/sso/providers') {
      return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ providers: SSO_PROVIDERS.map(provider => ({ ...provider, startUrl: `${url.origin}${apiPrefix}/sso/${provider.id}/start` })) }) })
    }
    const body = request.postData() ? request.postDataJSON() : undefined
    calls.push({ method, path, body, query: Object.fromEntries(url.searchParams) })
    const [status, answer, extra = {}] = answers(method, path, body, url)
    await route.fulfill({ status, headers: { ...headers, ...extra }, contentType: 'application/json', body: answer ? JSON.stringify(answer) : '' })
  })
  return { calls }
}

async function ssoShot(page, name) {
  if (!process.env.SSO_SHOTS) {
    return
  }
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))))
  await page.screenshot({ path: `${process.env.SSO_SHOTS}/${name}.png`, fullPage: true })
}

async function expectCardInsetOnPhone(page, what) {
  await page.setViewportSize({ width: 390, height: 844 })
  const [left, right] = await page.locator('.cwa-sign-in').evaluate((card) => {
    const box = card.getBoundingClientRect()
    return [box.left, document.documentElement.clientWidth - box.right]
  })
  assert(left >= 16 && right >= 16 && Math.abs(left - right) < 1, `${what} keeps the card 1rem from both edges of a phone: ${left} ${right}`)
  await page.setViewportSize({ width: 1280, height: 900 })
}

async function ssoAtPhoneWidth(page, name) {
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, `${name} is wider than a phone`)
  await ssoShot(page, `${name}-phone`)
  await page.setViewportSize({ width: 1280, height: 900 })
}

test('133. the login page offers Google, Microsoft and GitHub below the password form, and a site\'s own OpenID Connect provider as a neutral button, each going to its start with the redirect, and every refusal the provider sends back is said in plain words naming it', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 401/)
  await page.context().clearCookies()
  await meWith(t, {}, () => false)
  const { calls } = await answerSso(t, (method, path) => {
    if (path === '/sso/google/start') {
      return [302, undefined, { location: `${base}/login?sso_error=cancelled` }]
    }
    return path === '/sso/acme/start' ? [302, undefined, { location: `${base}/login?sso_error=provider_error` }] : [404]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/login?redirect=${encodeURIComponent('/_cwa/pages')}`)
  const buttons = page.getByTestId('sso-sign-in').getByRole('link')
  await expect(buttons).toHaveText(['Sign in with Google', 'Sign in with Microsoft', 'Sign in with GitHub', 'Continue with Acme sign-in'])
  await expect(buttons.last().locator('[data-sso-logo="key"]')).toHaveCount(1)
  const [brandFill, genericFill, cardFill] = await page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.backgroundColor = 'var(--cwa-color-field)'
    document.querySelector('.cwa-sign-in').append(probe)
    const fills = [
      getComputedStyle(document.querySelector('[data-sso-provider="google"]')).backgroundColor,
      getComputedStyle(document.querySelector('[data-sso-provider="oidc"]')).backgroundColor,
      getComputedStyle(probe).backgroundColor,
    ]
    probe.remove()
    return fills
  })
  assert(genericFill !== brandFill && genericFill === cardFill, `The generic provider takes the card's field colour: ${genericFill} ${brandFill} ${cardFill}`)
  for (const href of await buttons.evaluateAll(links => links.map(link => link.href))) {
    expect(new URL(href).searchParams.get('redirect')).toBe('/_cwa/pages')
  }
  const formBottom = await page.locator('form button[type="submit"]').evaluate(button => button.getBoundingClientRect().bottom)
  const firstTop = await buttons.first().evaluate(link => link.getBoundingClientRect().top)
  assert(firstTop > formBottom, 'The providers sit below the password form')
  const heights = await buttons.evaluateAll(links => links.map(link => Math.round(link.getBoundingClientRect().height)))
  const widths = await buttons.evaluateAll(links => links.map(link => Math.round(link.getBoundingClientRect().width)))
  assert(new Set(heights).size === 1 && new Set(widths).size === 1, `Every provider's button has one size: ${heights} ${widths}`)
  await settle()
  await ssoShot(page, 'login-providers')
  await expectCardInsetOnPhone(page, 'The playground\'s own login page')
  await ssoAtPhoneWidth(page, 'login-providers')

  await buttons.first().click()
  await expect(page.getByTestId('auth-error')).toHaveText('Signing in with Google was cancelled.')
  await expect.poll(() => new URL(page.url()).search).toBe('')
  expect(calls.map(({ path, query }) => [path, query.redirect])).toEqual([['/sso/google/start', '/_cwa/pages']])

  const refusals = {
    unknown_account: 'No account here is linked to that Google account. Sign in with your password, then link it in My profile.',
    link_required: 'An administrator must link a Google account themselves, while signed in, before signing in with it. Sign in with your password, then link Google in My profile.',
    invalid_state: 'Signing in with Google took too long, or was started in another browser. Try again.',
    provider_error: 'Google couldn\'t sign you in just now. Try again, or sign in with your password.',
    account_disabled: 'Your account is disabled, so you can\'t sign in. Contact the site\'s administrator.',
    email_not_verified: 'Your email address isn\'t verified yet. Open the link in the email we sent you, then try again.',
    too_many_requests: 'Too many sign-in attempts from this network. Wait a few minutes, then try again.',
  }
  for (const [code, words] of Object.entries(refusals)) {
    await page.goto(`${base}/login?sso_error=${code}&redirect=${encodeURIComponent('/_cwa/pages')}`)
    await expect(page.getByTestId('auth-error')).toHaveText(words)
    await expect.poll(() => [...new URL(page.url()).searchParams]).toEqual([['redirect', '/_cwa/pages']])
    await expect(buttons).toHaveCount(4)
    await settle()
    await ssoShot(page, `login-error-${code}`)
    if (code === 'unknown_account') {
      await ssoAtPhoneWidth(page, `login-error-${code}`)
    }
  }

  await page.goto(`${base}/login?redirect=${encodeURIComponent('/_cwa/pages')}`)
  await buttons.last().click()
  await expect(page.getByTestId('auth-error')).toHaveText('Acme sign-in couldn\'t sign you in just now. Try again, or sign in with your password.')
  expect(calls.map(({ path, query }) => [path, query.redirect]).at(-1)).toEqual(['/sso/acme/start', '/_cwa/pages'])
  await settle()
  await ssoShot(page, 'login-error-generic-provider_error')

  await page.goto(`${base}/forgot-password`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expectCardInsetOnPhone(page, 'The module\'s forgot password page')
})

test('134. coming back from a provider for an account with two-factor sign-in goes straight to the code step with the methods and trusted browser days the landing names, and the code signs in to the redirect; one that must set it up goes to setup, choosing a method or skipping it for now', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (401|422)/)
  await page.context().clearCookies({ name: 'cwa_auth' })
  let signedIn = false
  await meWith(t, {}, () => signedIn)
  await answerNoAssistants(t)
  await answerSso(t, () => [404])
  let skippable = false
  const { posts } = await answerTwoFactor(t, (method, path, body) => {
    if (path === '/2fa/totp') {
      return [200, { otpauthUri: TOTP_URI }]
    }
    if (skippable && method === 'GET' && path === '/2fa') {
      return [200, { enabled: false, methods: [], enrolMethods: ['totp', 'passkey'], required: true, recoveryCodesRemaining: 0, passkeysAvailable: true, passkeys: [], trustedDeviceDays: 30, canSkipSetup: true, setupSkipDays: 30, setupSkip: null }]
    }
    if (skippable && path === '/2fa/skip') {
      signedIn = true
      return [204]
    }
    if (path !== '/2fa/verify') {
      return [404]
    }
    signedIn = body.code === '123456'
    return signedIn ? [204] : [422, { violations: [{ propertyPath: 'code', code: CODE_REQUIRED, hint: 'totp,passkey,recovery', message: 'That code is not valid. Enter the code your authenticator app shows now.' }] }]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/login?two_factor=1&two_factor_methods=totp,passkey,recovery&trusted_device_days=30&redirect=${encodeURIComponent('/_cwa/account')}`)
  const code = page.getByLabel('Authentication code', { exact: true })
  await expect(code).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use a recovery code', exact: true })).toBeVisible()
  await expect(page.getByText('30 days')).toBeVisible()
  await expect.poll(() => [...new URL(page.url()).searchParams]).toEqual([['redirect', '/_cwa/account']])
  await expect(page.getByTestId('auth-error')).toHaveCount(0)
  await settle()
  await ssoShot(page, 'landing-two-factor')
  await ssoAtPhoneWidth(page, 'landing-two-factor')
  await code.fill('123456')
  await code.press('Enter')
  await page.getByRole('heading', { name: 'My profile' }).waitFor()
  expect(new URL(page.url()).pathname).toBe('/_cwa/account')
  expect(posts().filter(({ path }) => path === '/2fa/verify').map(({ body }) => body)).toEqual([{ code: '123456' }])

  signedIn = false
  await page.context().clearCookies({ name: 'cwa_auth' })
  await page.goto(`${base}/login?two_factor_enrolment=1&redirect=${encodeURIComponent('/_cwa/account')}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Protect your account')
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app', exact: true })).toBeVisible()
  await settle()
  await ssoShot(page, 'landing-two-factor-enrolment')

  skippable = true
  await page.goto(`${base}/login?two_factor_enrolment=1&redirect=${encodeURIComponent('/_cwa/account')}`)
  const choice = page.getByRole('radiogroup', { name: 'How you\'ll confirm it\'s you', exact: true })
  await expect(choice.getByRole('radio')).toHaveCount(2)
  await expect(choice.getByRole('radio').first()).toHaveAccessibleName('Passkey')
  await expect(choice.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true')
  await expect(choice.getByText('Recommended', { exact: true })).toBeVisible()
  const skip = page.getByRole('button', { name: 'Remind me in 30 days', exact: true })
  await expect(skip).toBeVisible()
  await settle()
  await ssoShot(page, 'landing-two-factor-enrolment-choice')
  await skip.click()
  await page.getByRole('heading', { name: 'My profile' }).waitFor()
  expect(new URL(page.url()).pathname).toBe('/_cwa/account')
  expect(posts().filter(({ path }) => path === '/2fa/skip').map(({ body }) => body)).toEqual([undefined])
})

test('135. My profile lists linked accounts: Link asks for the password and leaves for the provider, coming back linked says so, Remove asks first, and the last way to sign in is refused in words', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (404|422)/)
  await answerNoAssistants(t)
  await answerTwoFactor(t, () => [404])
  let identities = [
    { provider: 'google', name: 'Google', email: 'a***@gmail.com', linkedAt: '2026-11-20T10:00:00+00:00', lastUsedAt: '2026-12-08T09:30:00+00:00' },
    { provider: 'github', name: 'GitHub', email: null, linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null },
  ]
  const authorize = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=abc'
  await page.route('https://login.microsoftonline.com/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Microsoft</title><h1>Sign in to Microsoft</h1>' }))
  const { calls } = await answerSso(t, (method, path, body) => {
    if (path === '/sso/identities') {
      return [200, { identities }]
    }
    if (path === '/sso/microsoft/link') {
      return body.password === 'admin' ? [200, { authorizationUrl: authorize }] : [422, { violations: [{ propertyPath: 'password', message: body.password ? 'The password is not correct.' : 'Enter your current password.' }] }]
    }
    if (path.endsWith('/unlink') && body?.password !== 'admin') {
      return [422, { violations: [{ propertyPath: 'password', message: body?.password ? 'The password is not correct.' : 'Enter your current password.' }] }]
    }
    if (path === '/sso/identities/github/unlink') {
      identities = identities.filter(({ provider }) => provider !== 'github')
      return [204]
    }
    if (path === '/sso/identities/google/unlink') {
      return [422, { violations: [{ propertyPath: 'provider', code: LAST_WAY_TO_SIGN_IN, message: 'This is the only way left to sign in to your account, so it cannot be removed.' }] }]
    }
    return [404]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/account#security`)
  await expect(page.getByRole('tab', { name: 'Sign-in security', exact: true })).toHaveAttribute('aria-selected', 'true')
  const section = page.getByTestId('linked-accounts')
  await expect(section.locator('[data-sso-row="google"]')).toContainText('a***@gmail.com')
  await expect(section.locator('[data-sso-row="microsoft"]')).toContainText('Not linked')
  await expect(section.locator('[data-sso-row="github"]')).toContainText('Never used to sign in')
  await expect(section.locator('[data-sso-row="acme"]')).toContainText('Acme sign-in')
  await expect(section.locator('[data-sso-row="acme"] [data-sso-logo="key"]')).toHaveCount(1)
  await expect(section.getByRole('button', { name: 'Link your Acme sign-in account', exact: true })).toBeVisible()
  await expect(section).toContainText('Sign in with Google, Microsoft, GitHub or Acme sign-in instead of your password.')
  await settle()
  await ssoShot(page, 'linked-accounts')
  await ssoAtPhoneWidth(page, 'linked-accounts')

  await section.getByRole('button', { name: 'Link your Microsoft account', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Link your Microsoft account')
  const password = dialog.getByLabel('Your current password', { exact: true })
  await password.fill('wrong')
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog.getByTestId('confirm-password-error')).toHaveText('The password is not correct.')
  await settle()
  await ssoShot(page, 'link-confirm')
  await ssoAtPhoneWidth(page, 'link-confirm')
  await password.fill('admin')
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.waitForURL(authorize)
  expect(calls.filter(({ path }) => path === '/sso/microsoft/link').map(({ body }) => body)).toEqual([{ redirect: '/_cwa/account' }, { redirect: '/_cwa/account', password: 'wrong' }, { redirect: '/_cwa/account', password: 'admin' }])

  identities = [...identities, { provider: 'microsoft', name: 'Microsoft', email: 'p***@example.com', linkedAt: '2026-12-09T10:00:00+00:00', lastUsedAt: null }]
  await page.goto(`${base}/_cwa/account?sso_linked=microsoft`)
  await expect(page.getByTestId('toast-title').filter({ hasText: 'Microsoft account linked' })).toBeVisible()
  await expect.poll(() => new URL(page.url()).search + new URL(page.url()).hash).toBe('#security')
  await expect(page.getByRole('tab', { name: 'Sign-in security', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(section.locator('[data-sso-row="microsoft"]')).toContainText('p***@example.com')
  await settle()
  await ssoShot(page, 'linked-toast')

  await section.getByRole('button', { name: 'Remove your GitHub account', exact: true }).click()
  await expect(dialog).toContainText('Remove your GitHub account?')
  await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
  await settle()
  await ssoShot(page, 'unlink-confirm')
  await ssoAtPhoneWidth(page, 'unlink-confirm')
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(section.locator('[data-sso-row="github"]')).toContainText('Not linked')
  expect(calls.filter(({ path }) => path.endsWith('/unlink')).map(({ path, body }) => [path, body])).toEqual([['/sso/identities/github/unlink', { password: 'admin' }]])
  await section.getByRole('button', { name: 'Remove your Google account', exact: true }).click()
  await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByTestId('toast-description').filter({ hasText: 'Google is the only way left to sign in to your account. Link another account first.' })).toBeVisible()
  await expect(section.locator('[data-sso-row="google"]')).toContainText('a***@gmail.com')
  await settle()
  await ssoShot(page, 'unlink-last-way')

  identities = identities.map(identity => identity.provider === 'google' ? { ...identity, needsRelink: true } : identity)
  await page.goto(`${base}/_cwa/account?sso_error=too_many_requests`)
  await expect(page.getByTestId('toast-title').filter({ hasText: 'Too many attempts from this network. Wait a few minutes, then link Microsoft again.' })).toBeVisible()
  await expect.poll(() => new URL(page.url()).search + new URL(page.url()).hash).toBe('#security')
  await expect(section.locator('[data-sso-row="google"] [data-sso-relink]')).toHaveText('Link it again to keep signing in with Google.')
  await expect(section.getByRole('button', { name: 'Link your Google account again', exact: true })).toBeVisible()
  await expect(section.getByRole('button', { name: 'Remove your Google account', exact: true })).toHaveCount(0)
  await settle()
  await ssoShot(page, 'link-again')
})

test('136. a user admin sees a user\'s linked accounts beside sign-in with linked accounts only, can\'t turn it on while none is linked, turns it on after a danger confirm, and a refusal shows on the switch', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 422/)
  const user = { '@id': `${apiPrefix}/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10`, '@type': 'User', 'username': 'pat', 'emailAddress': 'pat@example.com', 'emailAddressVerified': true, 'enabled': true, 'roles': ['ROLE_CMS_ADMIN', 'ROLE_USER'], 'createdAt': '2026-11-01T10:00:00+00:00', 'updatedAt': '2026-12-01T10:00:00+00:00', 'ssoOnly': false, 'ssoProviders': [], '_metadata': { persisted: true } }
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id,if-match', 'access-control-allow-methods': 'GET,PATCH' }
  const patches = []
  let linked = false
  await answerSso(t, () => [404])
  await page.route(url => url.pathname.startsWith(`${apiPrefix}/users`), async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    if (request.method() === 'PATCH') {
      patches.push(request.postDataJSON())
      if (!linked) {
        return route.fulfill({ status: 422, headers, contentType: 'application/problem+json', body: JSON.stringify({ violations: [{ propertyPath: 'ssoOnly', code: 'a5d1e7a2-0f43-4e0c-9a3b-6f6c6a7b2d11', message: 'Link a sign-in provider to this account before making it sign in only with one.' }] }) })
      }
      Object.assign(user, request.postDataJSON())
    }
    return route.fulfill({
      headers,
      contentType: 'application/ld+json',
      body: JSON.stringify(new URL(request.url()).pathname === user['@id'] ? user : { '@id': `${apiPrefix}/users`, 'member': [user], 'totalItems': 1 }),
    })
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/users/${encodeURIComponent(user['@id'])}`)
  const toggle = page.getByRole('switch', { name: 'Sign in with linked accounts only', exact: true })
  const field = page.locator('[data-cwa-field]').filter({ has: toggle })
  await expect(field).toContainText('No linked accounts')
  await expect(toggle).toBeDisabled()
  await toggle.scrollIntoViewIfNeeded()
  await settle()
  await ssoShot(page, 'sso-only-none-linked')
  user.ssoProviders = ['google', 'acme']
  await page.reload()
  await expect(field).toContainText('Linked: Google, Acme sign-in')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.scrollIntoViewIfNeeded()
  await settle()
  await ssoShot(page, 'sso-only-toggle')
  await page.getByTestId('dialog-save').click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('Let “pat” sign in with linked accounts only?')
  await expect(confirm).toContainText('They are signed out everywhere, and their password is deleted.')
  await settle()
  await ssoShot(page, 'sso-only-confirm')
  await ssoAtPhoneWidth(page, 'sso-only-confirm')
  await confirm.getByRole('button', { name: 'Save and sign them out', exact: true }).click()
  await expect(field).toContainText('Link a sign-in provider to this account before making it sign in only with one.')
  await settle()
  await ssoShot(page, 'sso-only-refused')
  linked = true
  await page.getByTestId('dialog-save').click()
  await confirm.getByRole('button', { name: 'Save and sign them out', exact: true }).click()
  await expect(page.getByTestId('toast-title').filter({ hasText: 'User saved' })).toBeVisible()
  expect(patches).toEqual([{ ssoOnly: true }, { ssoOnly: true }])
})

test('137. someone who signs in only with linked accounts is sent to sign in again before removing one, comes back told what to press, and then removes it with no password', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 404/)
  await meWith(t, { ssoOnly: true })
  await answerNoAssistants(t)
  await answerTwoFactor(t, () => [404])
  let identities = [
    { provider: 'google', name: 'Google', email: 'a***@gmail.com', linkedAt: '2026-11-20T10:00:00+00:00', lastUsedAt: '2026-12-08T09:30:00+00:00' },
    { provider: 'github', name: 'GitHub', email: null, linkedAt: '2026-12-01T10:00:00+00:00', lastUsedAt: null },
  ]
  const authorize = 'https://accounts.google.com/o/oauth2/v2/auth?state=again'
  await page.route('https://accounts.google.com/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Google</title><h1>Sign in with Google</h1>' }))
  const { calls } = await answerSso(t, (method, path) => {
    if (path === '/sso/identities') {
      return [200, { identities }]
    }
    if (path === '/sso/google/reauthenticate') {
      return [200, { authorizationUrl: authorize }]
    }
    if (path === '/sso/identities/github/unlink') {
      identities = identities.filter(({ provider }) => provider !== 'github')
      return [204]
    }
    return [404]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/account#security`)
  const section = page.getByTestId('linked-accounts')
  await section.getByRole('button', { name: 'Remove your GitHub account', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Confirm it\'s you with Google')
  await expect(dialog).toContainText('Press “Remove” beside GitHub again within 5 minutes to finish.')
  await expect(dialog.getByLabel('Your current password', { exact: true })).toHaveCount(0)
  await settle()
  await ssoShot(page, 'reauthenticate-confirm')
  await ssoAtPhoneWidth(page, 'reauthenticate-confirm')
  await dialog.getByRole('button', { name: 'Continue with Google', exact: true }).click()
  await page.waitForURL(authorize)
  expect(calls.filter(({ path }) => path.endsWith('/reauthenticate')).map(({ path, body }) => [path, body])).toEqual([['/sso/google/reauthenticate', { redirect: '/_cwa/account' }]])

  await page.goto(`${base}/_cwa/account?sso_reauthenticated=google`)
  await expect(page.getByTestId('toast-title').filter({ hasText: 'Signed in again with Google' })).toBeVisible()
  await expect(page.getByTestId('toast-description').filter({ hasText: 'Press “Remove” beside GitHub again within 5 minutes to finish.' })).toBeVisible()
  await expect.poll(() => new URL(page.url()).search + new URL(page.url()).hash).toBe('#security')
  await settle()
  await ssoShot(page, 'reauthenticated-toast')
  await section.getByRole('button', { name: 'Remove your GitHub account', exact: true }).click()
  await expect(dialog).toContainText('Remove your GitHub account?')
  await expect(dialog.getByLabel('Your current password', { exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(section.locator('[data-sso-row="github"]')).toContainText('Not linked')
  expect(calls.filter(({ path }) => path.endsWith('/unlink')).map(({ path, body }) => [path, body])).toEqual([['/sso/identities/github/unlink', {}]])
})

async function auditShot(target, name) {
  if (!process.env.AUDIT_SHOTS) {
    return
  }
  const page = 'context' in target ? target : target.page()
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))))
  await target.screenshot({ path: `${process.env.AUDIT_SHOTS}/${name}.png`, ...('context' in target ? { fullPage: true } : {}) })
}

test('138. Site settings\' Security log lists sign-ins and account changes in words with failures marked and whose account each was, searches them, narrows them by the counted filters, a bar of the chart and a person in the address, hides an address, opens one below its line to show its address, browser and the fingerprint of an unknown name, folds a repeated failure into one line, shows the raw text of each, says how many events are new without moving a line and keeps its place while they arrive, exports what the filters show after the password, and says which filter the API refused, and a user admin who is not a content admin opens it alone from the Dashboard', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id,x-cwa-background', 'access-control-allow-methods': 'GET,POST', 'access-control-expose-headers': 'content-disposition' }
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  const event = (id, overrides) => ({ id, createdAt: '2026-12-01T10:00:00+00:00', event: 'sign_in', outcome: 'success', reason: null, source: 'user', actor: { '@id': `${apiPrefix}/users/1`, 'username': 'admin' }, assistant: null, target: { '@id': `${apiPrefix}/users/1`, 'type': 'User', 'label': 'admin' }, clientAddress: '192.0.2.10', userAgent: chrome, attemptFingerprint: null, ...overrides })
  const entries = [
    event('5', { createdAt: '2026-12-02T09:40:00+00:00', event: 'site_setting_changed', source: 'assistant', assistant: { id: 'c1', name: 'Claude' }, actor: { '@id': `${apiPrefix}/users/2`, 'username': 'alice' }, target: { '@id': `${apiPrefix}/_/site_config_parameters/siteName`, 'type': 'SiteConfigParameter', 'label': 'siteName' } }),
    event('4', { createdAt: '2026-12-02T09:30:00+00:00', outcome: 'failure', reason: 'invalid_credentials', source: 'anonymous', actor: null, target: null, attemptFingerprint: '9f2c1e7a4b6d8c0e3f5a7b9d1c3e5f7a9b1d3f5a7c9e1b3d5f7a9c1e3b5d7f9a' }),
    event('3', { createdAt: '2026-12-02T09:20:00+00:00', outcome: 'failure', reason: 'invalid_code', source: 'anonymous', actor: null, target: { '@id': `${apiPrefix}/users/2`, 'type': 'User', 'label': 'alice' } }),
    event('2', { createdAt: '2026-12-01T16:05:00+00:00', event: 'user_roles_changed', target: { '@id': `${apiPrefix}/users/2`, 'type': 'User', 'label': 'alice' } }),
    event('1', { reason: 'sso_google' }),
    event('0', { createdAt: '2026-11-30T08:00:00+00:00', event: 'assistant_disconnected', source: 'console', reason: 'host_removed', actor: null, assistant: { id: 'c2', name: 'Claude' }, clientAddress: null, userAgent: null }),
    event('-1', { createdAt: '2026-11-29T12:00:00+00:00', event: 'password_changed', actor: { '@id': `${apiPrefix}/users/4`, 'username': 'bob' }, target: { '@id': `${apiPrefix}/users/4`, 'type': 'User', 'label': 'bob' }, impersonatedBy: { '@id': `${apiPrefix}/users/1`, 'label': 'admin' } }),
    event('-2', { createdAt: '2026-11-28T12:00:00+00:00', event: 'user_disabled', target: { '@id': `${apiPrefix}/users/3`, 'type': 'User', 'label': 'deleted-user-3f9a0c1d2e4b5a6f' } }),
  ]
  const answered = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
  await page.route('**/_/content_health', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ generatedAt: '2026-12-01T10:00:00.000000+00:00', componentGroups: [], componentPositions: [], components: [] }), headers: answered }))
  await page.route('**/_/uploadable_health', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ generatedAt: '2026-12-01T10:00:00.000000+00:00', orphanedFiles: [], missingFiles: [] }), headers: answered }))
  await page.route('**/_/version', route => route.fulfill({ contentType: 'application/json', body: '{"version":"2.0.0"}', headers: answered }))
  const reads = []
  const exports = []
  let perPage = 50
  await page.route(/\/_api\/_\/audit_log_entries/, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const { pathname, searchParams } = new URL(request.url())
    const query = Object.fromEntries(searchParams)
    if (pathname.endsWith('/export')) {
      const body = request.postDataJSON()
      exports.push({ query, body })
      return body.password === 'admin'
        ? route.fulfill({ status: 200, headers: { ...headers, 'content-disposition': 'attachment; filename=security-log-2026-12-20.csv' }, contentType: 'text/csv; charset=utf-8', body: '\uFEFFWhen,Event\r\n' })
        : route.fulfill({ status: 422, headers, contentType: 'application/problem+json', body: JSON.stringify({ violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }) })
    }
    const counting = pathname.endsWith('/counts')
    const isBackground = request.headers()['x-cwa-background'] === '1'
    counting || isBackground || reads.push(query)
    if (query.actor && !query.actor.includes('/users/')) {
      return route.fulfill({ status: 400, headers, contentType: 'application/problem+json', body: JSON.stringify({ title: 'An error occurred', status: 400, detail: 'Bad Request', parameter: 'actor' }) })
    }
    const read = {
      event: entry => entry.event,
      outcome: entry => entry.outcome,
      source: entry => entry.source,
      actor: entry => entry.actor?.['@id'],
      target: entry => entry.target?.['@id'],
      clientAddress: entry => entry.clientAddress,
    }
    const asked = name => [...searchParams.getAll(name), ...searchParams.getAll(`${name}[]`)]
    const place = name => entries.findIndex(({ id }) => id === query[name])
    if (query.upTo && place('upTo') < 0) {
      return route.fulfill({ status: 400, headers, contentType: 'application/problem+json', body: JSON.stringify({ detail: 'Bad Request', parameter: 'upTo' }) })
    }
    const matching = except => entries.filter((entry, index) => (!query.upTo || index >= place('upTo')) && (!query.newerThan || index < place('newerThan')) && Object.entries(read).every(([field, of]) =>
      (field === except || !asked(field).length || asked(field).includes(of(entry))) && !asked(`not[${field}]`).includes(of(entry)))
    && (query.q ?? '').toLowerCase().split(' ').every(word => JSON.stringify(entry).toLowerCase().includes(word))
    && (!query['createdAt[after]'] || new Date(entry.createdAt) >= new Date(query['createdAt[after]']))
    && (!query['createdAt[before]'] || new Date(entry.createdAt) <= new Date(query['createdAt[before]'])))
    const shown = matching()
    if (counting) {
      const times = shown.map(entry => new Date(entry.createdAt).getTime())
      const [from, to] = [Math.min(...times), Math.max(...times)]
      const size = Math.max(1, Math.ceil((to - from) / Number(query.buckets)))
      const buckets = times.length ? Array.from({ length: Math.max(1, Math.ceil((to - from) / size)) }, (_, index) => ({ from: from + size * index, to: Math.min(to, from + size * (index + 1)) })) : []
      const counted = field => Object.entries(Object.groupBy(matching(field).filter(read[field]), read[field])).map(([value, found]) => ({ value, count: found.length, label: found[0].actor?.username ?? null })).sort((one, other) => other.count - one.count)
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({
        totalItems: shown.length,
        failures: shown.filter(entry => entry.outcome === 'failure').length,
        timedOut: 0,
        from: times.length ? new Date(from).toISOString() : null,
        to: times.length ? new Date(to).toISOString() : null,
        buckets: buckets.map((bucket, index) => {
          const found = shown.filter(({ createdAt }) => Math.min(buckets.length - 1, Math.floor((new Date(createdAt) - from) / size)) === index)
          const failure = found.filter(entry => entry.outcome === 'failure').length
          return { from: new Date(bucket.from).toISOString(), to: new Date(bucket.to).toISOString(), success: found.length - failure, failure, timedOut: 0 }
        }),
        values: Object.fromEntries(['event', 'outcome', 'source', 'actor', 'clientAddress'].map(field => [field, counted(field)])),
      }) })
    }
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ '@id': `${apiPrefix}/_/audit_log_entries`, '@type': 'AuditLog', 'totalItems': shown.length, 'itemsPerPage': perPage, 'page': Number(query.page ?? 1), 'entries': shown.slice((Number(query.page ?? 1) - 1) * perPage).slice(0, perPage) }) })
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/settings#security`)
  const log = page.getByTestId('security-log')
  const rows = log.getByTestId('log-list-line')
  await expect(rows).toHaveCount(8)
  await expect(rows.nth(0)).toContainText('Claude, alice\'s assistant · siteName')
  await expect(rows.nth(1)).toContainText('Sign-in failed')
  await expect(rows.nth(1)).toContainText('Not signed in · Unknown username · Wrong username or password')
  await expect(rows.nth(1).getByTestId('log-list-failed')).toBeVisible()
  await expect(rows.nth(2)).toContainText('Not signed in · for alice · Wrong two-factor code')
  await expect(rows.nth(3)).toContainText('admin · for alice')
  await expect(rows.nth(4)).not.toContainText('for admin')
  await expect(rows.nth(4)).toContainText('admin · with Google')
  await expect(rows.nth(5)).toContainText('Assistant disconnected')
  await expect(rows.nth(5)).toContainText('Console · Claude · for admin · Its address was removed from the allowed list')
  await expect(rows.nth(4).getByTestId('log-list-failed')).toHaveCount(0)
  await expect(rows.nth(6)).toContainText('Password changed')
  await expect(rows.nth(6)).toContainText('bob (admin acting as them)')
  await expect(rows.nth(7)).toContainText('admin · for Deleted user')
  expect(reads).toEqual([{}])
  await settle()
  await auditShot(page, 'security-list')
  await auditShot(rows.nth(1), 'security-failure-row')

  const filters = log.getByRole('complementary', { name: 'Security log filters' })
  await expect(log.getByTestId('security-log-count')).toHaveText('8 events, 2 failed')
  await filters.getByRole('group', { name: 'Result' }).getByRole('button', { name: /^Failed/ }).click()
  await expect(page).toHaveURL(/\?outcome=failure#security$/)
  await expect(rows).toHaveCount(2)
  await filters.getByRole('group', { name: 'Result' }).getByRole('button', { name: /^Failed/ }).click()
  await expect(rows).toHaveCount(8)
  await log.getByTestId('activity-bar').last().click()
  await expect(page).toHaveURL(/\?after=.*&before=.*#security$/)
  await expect(rows).toHaveCount(3)
  await settle()
  await auditShot(page, 'security-filters')
  await log.getByTestId('security-log-clear-between').click()
  await expect(rows).toHaveCount(8)
  await log.getByRole('searchbox', { name: 'Search the security log' }).fill('alice roles')
  await expect(page).toHaveURL(/\?q=alice\+roles#security$/)
  await expect(rows).toHaveCount(1)
  await log.getByRole('searchbox', { name: 'Search the security log' }).fill('nobody')
  await expect(log.getByTestId('log-list-empty')).toHaveText('No events match these filters.')
  await settle()
  await auditShot(page, 'security-filtered-empty')
  await log.getByTestId('security-log-clear-filters').click()
  await expect(page).toHaveURL(/\/_cwa\/settings#security$/)
  await expect(rows).toHaveCount(8)

  await log.getByTestId('log-list-line').nth(1).click()
  const dialog = log.getByTestId('log-list-detail')
  await expect(dialog.getByTestId('security-entry-unknown-username')).toHaveText('Unknown username')
  await expect(dialog.getByTestId('security-entry-fingerprint')).toContainText(entries[1].attemptFingerprint)
  await expect(dialog.getByRole('button', { name: `Copy fingerprint ${entries[1].attemptFingerprint}` })).toBeVisible()
  await expect(dialog.getByTestId('security-entry-address')).toContainText('192.0.2.10')
  await expect(dialog.getByTestId('security-entry-browser')).toContainText('Chrome 131 on macOS')
  await settle()
  await auditShot(page, 'security-detail')
  await dialog.getByTestId('security-hide-clientAddress').click()
  await expect(page).toHaveURL(/\?hideClientAddress=192\.0\.2\.10#security$/)
  await expect(rows).toHaveCount(1)
  await log.getByTestId('security-log-show-clientAddress').click()
  await expect(rows).toHaveCount(8)

  await log.getByTestId('log-list-line').first().click()
  await expect(dialog.getByTestId('security-entry-person')).toContainText('Claude, alice\'s assistant')
  await expect(dialog.getByTestId('security-entry-assistant')).toHaveText('Assistant')
  await settle()
  await auditShot(page, 'security-assistant')
  await dialog.getByTestId('security-filter-actor').click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => new URL(page.url()).searchParams.get('actor')).toBe(`${apiPrefix}/users/2`)
  expect(new URL(page.url()).hash).toBe('#security')
  await expect(rows).toHaveCount(1)
  await expect(log.getByTestId('security-log-clear-actor')).toHaveText('Events by alice')
  await log.getByTestId('security-log-clear-actor').click()
  await expect(rows).toHaveCount(8)
  await log.getByTestId('log-list-line').nth(6).click()
  await expect(dialog.getByTestId('security-entry-person')).toContainText('bob')
  await expect(dialog.getByTestId('security-entry-impersonator')).toContainText('admin')
  await expect(dialog.getByTestId('security-entry-open-impersonator')).toHaveAttribute('href', /\/_cwa\/users\//)
  await settle()
  await auditShot(dialog, 'security-impersonated')
  await log.getByTestId('log-list-line').nth(7).click()
  await expect(dialog.getByTestId('security-entry-target')).toContainText('Deleted user')
  await expect(dialog.getByRole('button', { name: 'Copy pseudonym deleted-user-3f9a0c1d2e4b5a6f' })).toBeVisible()
  await expect(dialog.getByTestId('security-entry-open-user')).toHaveCount(0)
  await settle()
  await auditShot(dialog, 'security-deleted-user')
  await log.getByTestId('log-list-line').nth(2).click()
  await expect(dialog.getByTestId('security-entry-target')).toContainText('alice')
  await dialog.getByTestId('security-filter-target').click()
  await expect(log.getByTestId('security-log-clear-target')).toHaveText('Events about alice')
  await expect(rows).toHaveCount(2)

  await log.getByTestId('security-log-clear-target').click()
  entries.unshift(...['09:59:00', '09:55:00', '09:51:00'].map((at, index) => event(`9${index}`, { createdAt: `2026-12-02T${at}+00:00`, outcome: 'failure', reason: 'invalid_credentials', source: 'anonymous', actor: null, target: { '@id': `${apiPrefix}/users/2`, 'type': 'User', 'label': 'alice' }, clientAddress: '2001:db8:85a3:8d3:1319:8a2e:370:7348' })))
  await log.getByRole('button', { name: 'Failed sign-ins' }).click()
  await expect(page).toHaveURL(/\?event=sign_in&outcome=failure#security$/)
  await expect(rows).toHaveCount(3)
  await expect(rows.first().getByTestId('log-list-count')).toContainText('×3')
  await rows.first().focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByTestId('security-entry-when')).toContainText('3 times on')
  await page.keyboard.press('ArrowDown')
  await expect(rows.nth(1)).toBeFocused()
  await settle()
  await auditShot(page, 'security-folded')
  await log.getByRole('button', { name: 'Raw', exact: true }).click()
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(3)).toContainText('sign_in outcome=failure reason=invalid_credentials source=anonymous clientAddress=192.0.2.10')
  await settle()
  await auditShot(page, 'security-raw')
  await log.getByRole('button', { name: 'Readable', exact: true }).click()
  entries.splice(0, 3)

  const newEvents = log.getByTestId('security-log-new')
  const arrive = (...ids) => entries.unshift(...ids.map(id => event(id, { createdAt: '2026-12-02T10:30:00+00:00' })))
  const lineTops = () => rows.evaluateAll(found => found.map(row => row.getBoundingClientRect().top))
  await page.route(/\/_api\/me(\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') {
      return route.fallback()
    }
    const response = await route.fetch()
    return route.fulfill({ response, headers: { ...response.headers(), link: `${response.headers().link}, <${new URL(route.request().url()).origin}${mercurePath}>; rel="mercure"` } })
  })
  perPage = 5
  const connected = page.waitForRequest(request => new URL(request.url()).pathname === mercurePath)
  await page.goto(`${base}/_cwa/settings#security`)
  await expect(rows).toHaveCount(5)
  await connected
  await settle()
  for (const width of [1280, 700, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await settle()
    const tops = await lineTops()
    arrive(`new-${width}`)
    t.publish({ '@type': 'CwaAuditLogUpdate' })
    await expect(newEvents).toHaveText('1 new event')
    await settle()
    expect(await lineTops()).toEqual(tops)
    assert(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `The Security log is wider than ${width}px`)
    await auditShot(page, `security-new-${width}`)
    if (width !== 390) {
      await newEvents.click()
      await expect(newEvents).toHaveCount(0)
      await expect(log.locator('[data-log-list]')).toBeFocused()
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  const firstLine = await rows.first().textContent()
  await log.getByRole('button', { name: 'Next page' }).click()
  await expect(page).toHaveURL(/\?page=2&upTo=new-700#security$/)
  await expect(newEvents).toHaveText('1 new event')
  await page.reload()
  await expect(rows).toHaveCount(5)
  await log.getByRole('button', { name: 'Page 1', exact: true }).click()
  await expect(page).toHaveURL(/\?upTo=new-700#security$/)
  await expect(rows.first()).toHaveText(firstLine)
  entries.splice(0, 3)
  perPage = 50
  t.allowConsoleErrors(/status of 400 \(Bad Request\)/, refusedResource)
  await page.goto(`${base}/_cwa/settings?page=2&upTo=gone#security`)
  await expect(page).toHaveURL(/\/_cwa\/settings#security$/)
  await expect(rows).toHaveCount(8)
  await expect(log.getByTestId('alert')).toHaveCount(0)

  await log.getByRole('button', { name: 'Failed sign-ins' }).click()
  await expect(rows).toHaveCount(2)
  await log.getByRole('button', { name: 'Export', exact: true }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('The export is recorded in this log.')
  await settle()
  await auditShot(page, 'security-export')
  await confirm.getByLabel(/password/i).first().fill('wrong')
  await confirm.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(confirm).toContainText('The password is not correct.')
  await confirm.getByLabel(/password/i).first().fill('admin')
  const downloading = page.waitForEvent('download')
  await confirm.getByRole('button', { name: 'Export', exact: true }).click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('security-log-2026-12-20.csv')
  expect(await readFile(await file.path(), 'utf8')).toBe('\uFEFFWhen,Event\r\n')
  expect(exports.at(-1)).toEqual({ query: { event: 'sign_in', outcome: 'failure' }, body: { password: 'admin' } })
  await expect(confirm).toHaveCount(0)

  await page.goto(`${base}/_cwa/settings?actor=${encodeURIComponent(`${apiPrefix}/_/pages/1`)}#security`)
  await expect(log.getByTestId('alert')).toContainText('The API refused the Person filter. Change it, or clear the filters.')
  await log.getByTestId('security-log-clear-filters').click()
  await expect(rows).toHaveCount(8)

  await page.setViewportSize({ width: 390, height: 844 })
  await settle()
  assert(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'The Security log tab is wider than a phone')
  await auditShot(page, 'security-phone')
  await log.getByTestId('log-list-line').nth(1).click()
  await expect(dialog.getByTestId('security-entry-fingerprint')).toBeVisible()
  await settle()
  await auditShot(page, 'security-detail-phone')
  await log.getByTestId('security-log-filters-open').click()
  const sheet = page.getByTestId('security-log-sheet')
  await expect(sheet.getByRole('group', { name: 'What' })).toBeVisible()
  await settle()
  await auditShot(page, 'security-sheet-phone')
  await sheet.getByRole('button', { name: /^Roles changed/ }).click()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(rows).toHaveCount(1)

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.route(/\/_api\/me(\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') {
      return route.fallback()
    }
    const response = await route.fetch()
    const user = await response.json()
    return route.fulfill({ response, json: { ...user, roles: ['ROLE_USER_ADMIN', 'ROLE_USER'] } })
  })
  await page.route(/\/_api\/users\?/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ totalItems: 2 }), headers: answered }))
  const asked = []
  page.on('request', request => asked.push(new URL(request.url()).pathname))
  await page.goto(`${base}/_cwa`)
  await page.getByRole('link', { name: 'Security log' }).click()
  await expect(page).toHaveURL(/\/_cwa\/settings#security$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Security log' })).toBeVisible()
  await expect(rows).toHaveCount(8)
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await expect(page.getByTestId('form-group-save')).toHaveCount(0)
  await settle()
  expect(asked.filter(path => /site_config|orphaned|\/_\/version|change_histor/.test(path))).toEqual([])
  await auditShot(page, 'security-user-admin')
})

async function exportShot(page, name) {
  if (!process.env.EXPORT_SHOTS) {
    return
  }
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))))
  await page.screenshot({ path: `${process.env.EXPORT_SHOTS}/${name}.png`, fullPage: true })
}

test('150. My profile downloads your data after the password and a code, named as the API says, and says which lists were cut; a user admin downloads another user\'s and is told in words when that user is gone (#613)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(refusedResource, notFoundResource)
  await answerNoAssistants(t)
  const user = { '@id': `${apiPrefix}/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10`, '@type': 'User', 'username': 'pat', 'emailAddress': 'pat@example.com', 'emailAddressVerified': true, 'enabled': true, 'roles': ['ROLE_CMS_ADMIN', 'ROLE_USER'], 'createdAt': '2026-11-01T10:00:00+00:00', 'updatedAt': '2026-12-01T10:00:00+00:00', '_metadata': { persisted: true } }
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id', 'access-control-allow-methods': 'GET,POST', 'access-control-expose-headers': 'content-disposition' }
  const exported = { exportedAt: '2026-12-09T10:00:00+00:00', user: { username: 'admin' }, sessions: [], auditLog: [], changeHistory: [], truncated: { sessions: false, auditLog: true, changeHistory: false } }
  const exports = []
  await page.route(url => url.pathname.endsWith('/export') && (url.pathname === `${apiPrefix}/me/export` || url.pathname.startsWith(`${apiPrefix}/users/`)), async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const body = request.postDataJSON()
    const path = new URL(request.url()).pathname.replace(apiPrefix, '')
    exports.push({ path, body, contentType: request.headers()['content-type'] })
    if (path !== '/me/export') {
      return route.fulfill({ status: 404, headers, contentType: 'application/problem+json', body: JSON.stringify({ title: 'An error occurred', status: 404, detail: 'Not Found' }) })
    }
    if (body.password !== 'admin') {
      return route.fulfill({ status: 422, headers, contentType: 'application/problem+json', body: JSON.stringify({ violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }) })
    }
    if (body.twoFactorCode !== '123456') {
      return route.fulfill({ status: 422, headers, contentType: 'application/problem+json', body: JSON.stringify({ violations: [{ propertyPath: 'twoFactorCode', code: CODE_REQUIRED, hint: 'totp,recovery', payload: { methods: ['totp', 'recovery'] }, message: 'Confirm with a code from your authenticator app or a recovery code.' }] }) })
    }
    return route.fulfill({ headers: { ...headers, 'cache-control': 'private, no-store', 'content-disposition': 'attachment; filename=personal-data-me.json' }, contentType: 'application/json', body: JSON.stringify(exported) })
  })
  await page.route(url => url.pathname.startsWith(`${apiPrefix}/users`) && !url.pathname.endsWith('/export'), route => route.fulfill({
    headers,
    contentType: 'application/ld+json',
    body: JSON.stringify(new URL(route.request().url()).pathname === user['@id'] ? user : { '@id': `${apiPrefix}/users`, 'member': [user], 'totalItems': 1 }),
  }))

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/account#account`)
  const section = page.getByTestId('personal-data')
  await expect(section).toContainText('A JSON file of your account, sessions, sign-in security, assistants, security log and change history.')
  await section.scrollIntoViewIfNeeded()
  await settle()
  await exportShot(page, 'my-profile')
  await section.getByRole('button', { name: 'Download my data', exact: true }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('To download your data, confirm it\'s you.')
  const password = dialog.getByLabel('Your current password', { exact: true })
  await password.fill('wrong')
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(dialog.getByTestId('confirm-password-error')).toHaveText('The password is not correct.')
  await password.fill('admin')
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(dialog.getByTestId('confirm-code')).toBeVisible()
  await expect(password).toHaveValue('admin')
  await settle()
  await exportShot(page, 'step-up-code')
  await dialog.getByTestId('confirm-code').fill('123456')
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('personal-data-me.json')
  const file = await download.path()
  const { readFile } = await import('node:fs/promises')
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(exported)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('toast-description').filter({ hasText: 'The file holds only the latest 10,000 entries of the security log.' })).toBeVisible()
  await settle()
  await exportShot(page, 'truncated-toast')

  await page.goto(`${base}/_cwa/users/${encodeURIComponent(user['@id'])}`)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  const theirs = page.getByTestId('personal-data')
  await expect(theirs).toContainText('A JSON file of their account,')
  await theirs.scrollIntoViewIfNeeded()
  await settle()
  await exportShot(page, 'user-dialog')
  await theirs.getByRole('button', { name: 'Download their data', exact: true }).click()
  await expect(dialog).toContainText('To download pat\'s data, confirm it\'s you.')
  await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('toast-description').filter({ hasText: 'This user wasn\'t found. They may have been deleted.' })).toBeVisible()
  await settle()
  await exportShot(page, 'user-gone')

  expect(exports).toEqual([
    { path: '/me/export', body: { password: 'wrong' }, contentType: 'application/json' },
    { path: '/me/export', body: { password: 'admin' }, contentType: 'application/json' },
    { path: '/me/export', body: { password: 'admin', twoFactorCode: '123456' }, contentType: 'application/json' },
    { path: '/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10/export', body: { password: 'admin' }, contentType: 'application/json' },
  ])
})

const SESSION_ME = { idleTimeoutMinutes: null, effectiveIdleTimeoutMinutes: 5, defaultIdleTimeoutMinutes: 30 }

async function answerSessions(t, answers) {
  const { page, base } = t
  const calls = []
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id,x-cwa-background', 'access-control-allow-methods': 'GET,POST,PATCH' }
  await page.route(url => url.pathname === `${apiPrefix}/logout` || url.pathname.endsWith('/sign_out_everywhere'), async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const path = new URL(request.url()).pathname.replace(apiPrefix, '')
    calls.push({ method: request.method(), path, background: request.headers()['x-cwa-background'], contentType: request.headers()['content-type'] })
    const [status, answer] = answers(path)
    await route.fulfill({ status, headers, contentType: 'application/json', body: answer ? JSON.stringify(answer) : '' })
  })
  return { calls }
}

async function sessionShot(page, name) {
  if (!process.env.SESSION_SHOTS) {
    return
  }
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))))
  await page.screenshot({ path: `${process.env.SESSION_SHOTS}/${name}.png`, fullPage: false })
}

async function sessionAtPhoneWidth(page, name, surface = page.locator('html')) {
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await surface.evaluate(element => element.scrollWidth) <= 390, `${name} is wider than a phone`)
  await sessionShot(page, `${name}-phone`)
  await page.setViewportSize({ width: 1280, height: 900 })
}

test('139. an admin who does nothing is asked "Still there?" two minutes before their limit with a countdown, I\'m here keeps them, and at the limit a sign-in covers the page in edit mode, signs the session out and lets the same admin carry on where they were', async ({ cwa: t }) => {
  const { page, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 401/)
  let signedIn = true
  await meWith(t, SESSION_ME, () => signedIn)
  const { calls } = await answerSessions(t, (path) => {
    if (path === '/logout') {
      signedIn = false
    }
    return [204]
  })
  const { posts } = await answerTwoFactor(t, () => {
    signedIn = true
    return [204]
  })
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 900 })
  await openEditMode(t)
  const url = page.url()

  await page.clock.fastForward('03:01')
  const warning = page.getByTestId('session-still-there')
  await expect(warning).toBeVisible()
  await expect(warning).toHaveAttribute('role', 'alertdialog')
  await expect(page.getByTestId('session-countdown')).toHaveText(/^1:5\d$/)
  await page.clock.fastForward('00:10')
  await expect(page.getByTestId('session-countdown')).toHaveText(/^1:4\d$/)
  await sessionShot(page, 'still-there')
  const meReads = page.waitForRequest(request => new URL(request.url()).pathname === `${apiPrefix}/me` && request.method() === 'GET')
  await warning.getByRole('button', { name: 'I\'m here', exact: true }).click()
  expect((await meReads).headers()['x-cwa-background']).toBeUndefined()
  await expect(warning).toHaveCount(0)

  await page.clock.fastForward('05:01')
  const overlay = page.getByTestId('session-lock')
  await expect(overlay).toBeVisible()
  await expect(overlay.getByRole('heading', { level: 1 })).toHaveText('Sign in again to carry on')
  await expect(overlay).toContainText('Signed out after 5 minutes idle')
  await expect(page.locator('input[name="username"]')).toHaveValue('admin')
  expect(calls).toEqual([{ method: 'POST', path: '/logout', background: undefined, contentType: undefined }])
  await expect(page.getByRole('button', { name: 'Done', exact: true, includeHidden: true })).toBeAttached()
  await settle()
  await sessionShot(page, 'overlay')
  await sessionAtPhoneWidth(page, 'overlay', overlay)

  await page.locator('input[type="password"]').fill('admin')
  await page.locator('input[type="password"]').press('Enter')
  await expect(overlay).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
  expect(page.url()).toBe(url)
  expect(posts().map(({ path, body }) => [path, body])).toEqual([['/login', { username: 'admin', password: 'admin' }]])
  await settle()
})

test('140. a session that ended on the server is found by the next request the admin makes, which asks them to sign in again with their code, in place', async ({ cwa: t }) => {
  const { page, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (401|422)/)
  let signedIn = true
  await meWith(t, SESSION_ME, () => signedIn)
  await answerSessions(t, () => [204])
  const { posts } = await answerTwoFactor(t, (method, path, body) => {
    if (path === '/login') {
      return [200, { twoFactor: { methods: ['totp', 'recovery'], trustedDeviceDays: 30 } }]
    }
    if (body.code !== '123456') {
      return [422, { violations: [{ propertyPath: 'code', code: CODE_REQUIRED, message: 'That code is not valid. Enter the code your authenticator app shows now.' }] }]
    }
    signedIn = true
    return [204]
  })
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 900 })
  await openEditMode(t)
  const url = page.url()

  signedIn = false
  await page.clock.fastForward('02:40')
  await page.keyboard.press('Shift')
  const overlay = page.getByTestId('session-lock')
  await expect(overlay).toBeVisible()
  await expect(overlay).toContainText('Your session has ended')
  await page.locator('input[type="password"]').fill('admin')
  await page.locator('input[type="password"]').press('Enter')
  const code = overlay.getByLabel('Authentication code', { exact: true })
  await expect(code).toBeVisible()
  await code.fill('000000')
  await code.press('Enter')
  await expect(overlay.getByTestId('auth-error')).toHaveText('That code is not valid. Enter the code your authenticator app shows now.')
  await settle()
  await sessionShot(page, 'overlay-two-factor')
  await code.fill('123456')
  await code.press('Enter')
  await expect(overlay).toHaveCount(0)
  expect(page.url()).toBe(url)
  expect(posts().map(({ path }) => path)).toEqual(['/login', '/2fa/verify', '/2fa/verify'])
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
  await settle()
})

test('141. My profile chooses how long before asking to sign in again, up to the site default, shows a refusal on the field, and Sign out everywhere asks first, then signs this browser out too and lands on sign-in', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (401|404|422)/)
  let signedIn = true
  let chosen = null
  await meWith(t, { ...SESSION_ME, effectiveIdleTimeoutMinutes: 30 }, () => signedIn)
  await answerNoAssistants(t)
  await page.route(url => /\/_\/(routes|resource_manifest)\/\/$/.test(url.pathname), route => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }, contentType: 'application/json', body: '{}' }))
  const patches = []
  await page.route(url => /\/users\/[^/]+$/.test(url.pathname), async (route) => {
    const request = route.request()
    if (request.method() !== 'PATCH') {
      return route.fallback()
    }
    const body = request.postDataJSON()
    patches.push(body)
    const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
    if (body.idleTimeoutMinutes === 30) {
      return route.fulfill({ status: 422, headers, contentType: 'application/ld+json', body: JSON.stringify({ violations: [{ propertyPath: 'idleTimeoutMinutes', message: 'Choose 15 minutes or less.' }] }) })
    }
    chosen = body.idleTimeoutMinutes
    return route.fulfill({ headers, contentType: 'application/ld+json', body: JSON.stringify({ '@id': new URL(request.url()).pathname, '@type': 'User', 'username': 'admin', 'idleTimeoutMinutes': chosen, 'effectiveIdleTimeoutMinutes': chosen ?? 30, 'defaultIdleTimeoutMinutes': 30 }) })
  })
  const { calls } = await answerSessions(t, () => {
    signedIn = false
    return [204]
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/account#account`)
  const section = page.getByTestId('account-inactivity')
  await expect(section).toBeVisible()
  const select = section.getByRole('combobox', { name: 'Ask me to sign in again after' })
  await expect(select).toContainText('Site default (30 minutes)')
  await select.click()
  const listbox = page.getByRole('listbox')
  await expect(listbox.getByRole('option')).toHaveText(['Site default (30 minutes)', '5 minutes', '10 minutes', '15 minutes', '30 minutes'])
  await listbox.getByRole('option', { name: '15 minutes', exact: true }).click()
  await expect(select).toContainText('15 minutes')
  await select.click()
  await page.getByRole('listbox').getByRole('option', { name: '30 minutes', exact: true }).click()
  await expect(section).toContainText('Choose 15 minutes or less.')
  expect(patches).toEqual([{ idleTimeoutMinutes: 15 }, { idleTimeoutMinutes: 30 }])
  await section.scrollIntoViewIfNeeded()
  await settle()
  await sessionShot(page, 'inactivity-setting')

  await page.getByTestId('account-sign-out-everywhere-button').click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Sign out everywhere?')
  await expect(dialog).toContainText('This ends every session you have, on every device and browser, this one included.')
  await expect(dialog).toContainText('Every assistant connected to your account is disconnected')
  await settle()
  await sessionShot(page, 'sign-out-everywhere-own')
  await dialog.getByRole('button', { name: 'Sign out everywhere', exact: true }).click()
  await page.waitForURL(url => url.pathname === '/login')
  expect(calls).toEqual([{ method: 'POST', path: '/me/sign_out_everywhere', background: undefined, contentType: 'application/json' }])
  await settle()
})

test('142. a user admin sets a user\'s inactivity time in the user dialog and signs them out everywhere after a danger confirm, a refusal said in words, and can\'t do it to themselves', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of 403/)
  const user = { '@id': `${apiPrefix}/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10`, '@type': 'User', 'username': 'pat', 'emailAddress': 'pat@example.com', 'emailAddressVerified': true, 'enabled': true, 'roles': ['ROLE_CMS_ADMIN', 'ROLE_USER'], 'createdAt': '2026-11-01T10:00:00+00:00', 'updatedAt': '2026-12-01T10:00:00+00:00', 'idleTimeoutMinutes': null, 'effectiveIdleTimeoutMinutes': 30, 'defaultIdleTimeoutMinutes': 30, '_metadata': { persisted: true } }
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
  await page.route(url => url.pathname.startsWith(`${apiPrefix}/users`) && !url.pathname.endsWith('/sign_out_everywhere'), route => route.fulfill({
    headers,
    contentType: 'application/ld+json',
    body: JSON.stringify(new URL(route.request().url()).pathname === user['@id'] ? user : { '@id': `${apiPrefix}/users`, 'member': [user], 'totalItems': 1 }),
  }))
  let refuse = true
  const { calls } = await answerSessions(t, () => refuse ? [403, { title: 'Forbidden', status: 403, reason: 'cannot_manage_user' }] : [204])
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/users/${encodeURIComponent(user['@id'])}`)
  const section = page.getByTestId('user-sessions')
  await expect(section.getByLabel('Inactivity time', { exact: true })).toHaveValue('')
  await section.scrollIntoViewIfNeeded()
  await page.getByTestId('user-sign-out-everywhere').click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Sign “pat” out everywhere?')
  await expect(dialog).toContainText('Every assistant connected to their account is disconnected.')
  await settle()
  await sessionShot(page, 'sign-out-everywhere-user')
  await dialog.getByRole('button', { name: 'Sign out everywhere', exact: true }).click()
  await expect(page.getByText('You can\'t manage this user, so you can\'t sign them out.')).toBeVisible()
  refuse = false
  await page.getByTestId('user-sign-out-everywhere').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out everywhere', exact: true }).click()
  await expect(page.getByText('pat is signed out everywhere')).toBeVisible()
  expect(calls.map(({ path, contentType }) => [path, contentType])).toEqual([
    ['/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10/sign_out_everywhere', 'application/json'],
    ['/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10/sign_out_everywhere', 'application/json'],
  ])
  await settle()
})

test('151. a user admin forgets a user after a typed confirm and their own proof, told in words when they are the last super admin, and My profile deletes your own account after the password and a code, hidden when /me says the site has turned it off and explained when the API refuses, then signs you out and goes home (#620)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(refusedResource, notFoundResource)
  await answerNoAssistants(t)
  const user = { '@id': `${apiPrefix}/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10`, '@type': 'User', 'username': 'pat', 'emailAddress': 'pat@example.com', 'emailAddressVerified': true, 'enabled': true, 'roles': ['ROLE_CMS_ADMIN', 'ROLE_USER'], 'createdAt': '2026-11-01T10:00:00+00:00', 'updatedAt': '2026-12-01T10:00:00+00:00', '_metadata': { persisted: true } }
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-cwa-client-id', 'access-control-allow-methods': 'GET,POST' }
  const problem = (status, body) => ({ status, headers, contentType: 'application/problem+json', body: JSON.stringify({ title: 'An error occurred', status, ...body }) })
  const lastSuperAdmin = problem(422, { detail: 'This is the last super admin account.', violations: [{ propertyPath: '', message: 'This is the last super admin account.', code: null }] })
  const erasures = []
  let forgotten = false
  let selfDeleteOn = false
  await page.route(url => url.pathname === `${apiPrefix}/me/delete` || (url.pathname.startsWith(`${apiPrefix}/users/`) && url.pathname.endsWith('/forget')), async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    const body = request.postDataJSON()
    const path = new URL(request.url()).pathname.replace(apiPrefix, '')
    erasures.push({ path, body, contentType: request.headers()['content-type'] })
    if (body.password !== 'admin') {
      return route.fulfill(problem(422, { violations: [{ propertyPath: 'password', message: 'The password is not correct.' }] }))
    }
    if (body.twoFactorCode !== '123456') {
      return route.fulfill(problem(422, { violations: [{ propertyPath: 'twoFactorCode', code: CODE_REQUIRED, payload: { methods: ['totp', 'recovery'] }, message: 'Confirm with a code from your authenticator app or a recovery code.' }] }))
    }
    if (path !== '/me/delete') {
      if (erasures.filter(entry => entry.path === path && entry.body.twoFactorCode).length === 1) {
        return route.fulfill(lastSuperAdmin)
      }
      forgotten = true
      return route.fulfill({ status: 204, headers: { ...headers, 'cache-control': 'private, no-store' } })
    }
    if (!selfDeleteOn) {
      selfDeleteOn = true
      return route.fulfill(problem(404, { detail: 'Not Found' }))
    }
    return route.fulfill({ status: 204, headers: { ...headers, 'cache-control': 'private, no-store' } })
  })
  const userReads = []
  await page.route(url => url.pathname.startsWith(`${apiPrefix}/users`) && !url.pathname.endsWith('/forget'), (route) => {
    const path = new URL(route.request().url()).pathname
    userReads.push(path)
    return route.fulfill({
      headers,
      contentType: 'application/ld+json',
      body: JSON.stringify(path === user['@id'] ? user : { '@id': `${apiPrefix}/users`, 'member': forgotten ? [] : [user], 'totalItems': forgotten ? 0 : 1 }),
    })
  })
  await page.route(url => ['/_/routes//', '/_/resource_manifest//'].some(path => url.pathname.endsWith(path)), route => route.fulfill({ status: 404, headers, contentType: 'application/ld+json', body: '{}' }))

  async function stepUp(dialog, go) {
    await dialog.getByLabel('Your current password', { exact: true }).fill('admin')
    await dialog.getByRole('button', { name: go, exact: true }).click()
    await expect(dialog.getByTestId('confirm-code')).toBeVisible()
    await dialog.getByTestId('confirm-code').fill('123456')
    await dialog.getByRole('button', { name: go, exact: true }).click()
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/_cwa/users/${encodeURIComponent(user['@id'])}`)
  await page.getByRole('tab', { name: 'Info', exact: true }).click()
  const forget = page.getByTestId('account-erasure')
  await expect(forget).toContainText('removes their name and email wherever else the site recorded them')
  await forget.scrollIntoViewIfNeeded()
  await settle()
  await exportShot(page, 'user-dialog-forget')
  const dialog = page.getByRole('alertdialog')
  for (const attempt of [1, 2]) {
    await forget.getByRole('button', { name: 'Forget this user', exact: true }).click()
    await expect(dialog).toContainText('Their name and email are removed from the security log')
    await expect(dialog.getByRole('button', { name: 'Forget this user', exact: true })).toHaveAttribute('aria-disabled', 'true')
    await dialog.getByTestId('confirm-typed').fill('pat@example.com')
    if (attempt === 1) {
      await settle()
      await exportShot(page, 'forget-confirm')
    }
    await dialog.getByRole('button', { name: 'Forget this user', exact: true }).click()
    await expect(dialog).toContainText('To forget pat, confirm it\'s you.')
    await stepUp(dialog, 'Forget this user')
    await expect(dialog).toHaveCount(0)
    if (attempt === 1) {
      await expect(page.getByTestId('toast-description').filter({ hasText: 'They\'re the last super admin. Make someone else a super admin first.' })).toBeVisible()
      await settle()
      await exportShot(page, 'forget-last-super-admin')
    }
  }
  await expect(page.getByTestId('toast-title').filter({ hasText: '“pat” was forgotten' })).toBeVisible()
  await expect(page.getByTestId('user-dialog')).toHaveCount(0)
  await expect.poll(() => new URL(page.url()).pathname).toBe('/_cwa/users')
  await expect(page.getByText('pat@example.com')).toHaveCount(0)
  await settle()
  await exportShot(page, 'forgotten')

  let canDeleteSelf = false
  await page.route(url => url.pathname === `${apiPrefix}/me`, async (route) => {
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...await response.json(), canDeleteSelf } })
  })
  await page.goto(`${base}/_cwa/account#account`)
  await expect(page.getByTestId('personal-data')).toBeVisible()
  await settle()
  await expect(page.getByTestId('account-erasure')).toHaveCount(0)
  await exportShot(page, 'my-profile-cannot-delete')
  canDeleteSelf = true
  await page.reload()
  const own = page.getByTestId('account-erasure')
  await expect(own).toContainText('Deletes your account and signs you out everywhere.')
  await own.scrollIntoViewIfNeeded()
  await settle()
  await exportShot(page, 'my-profile-delete')
  for (const attempt of [1, 2]) {
    await own.getByRole('button', { name: 'Delete my account', exact: true }).click()
    await expect(dialog).toContainText('Your content edits stay. Your name is removed from the change history and the security log.')
    await expect(dialog.getByRole('button', { name: 'Download my data first', exact: true })).toBeVisible()
    await dialog.getByTestId('confirm-typed').fill('admin@example.com')
    if (attempt === 1) {
      await settle()
      await exportShot(page, 'delete-confirm')
    }
    await dialog.getByRole('button', { name: 'Permanently delete my account', exact: true }).click()
    await expect(dialog).toContainText('To delete your account, confirm it\'s you.')
    await stepUp(dialog, 'Permanently delete my account')
    await expect(dialog).toHaveCount(0)
    if (attempt === 1) {
      await expect(page.getByTestId('toast-description').filter({ hasText: 'Deleting your own account is turned off on this site. Ask a user admin.' })).toBeVisible()
      await expect(page).toHaveURL(`${base}/_cwa/account#account`)
      await settle()
      await exportShot(page, 'delete-turned-off')
    }
  }
  await expect(page.getByTestId('toast-title').filter({ hasText: 'Your account was deleted' })).toBeVisible()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/')
  expect(await page.evaluate(() => document.cookie.includes('cwa_auth=1'))).toBe(false)
  await settle()
  await exportShot(page, 'deleted-home')

  expect(erasures.filter(({ body }) => body.twoFactorCode)).toEqual([
    { path: '/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10/forget', body: { password: 'admin', twoFactorCode: '123456' }, contentType: 'application/json' },
    { path: '/users/0b6f3a1e-8a4b-4c55-9b0e-2f1d7c3e9a10/forget', body: { password: 'admin', twoFactorCode: '123456' }, contentType: 'application/json' },
    { path: '/me/delete', body: { password: 'admin', twoFactorCode: '123456' }, contentType: 'application/json' },
    { path: '/me/delete', body: { password: 'admin', twoFactorCode: '123456' }, contentType: 'application/json' },
  ])
  expect(erasures.some(({ path }) => path === '/logout')).toBe(false)
  expect(userReads.filter(path => path === `${apiPrefix}/users`).length).toBeGreaterThanOrEqual(2)
})

test('152. a content editor types a title on the page, which saves to its draft, and Publish is shown disabled, saying someone who can publish needs to do it', async ({ cwa: t }) => {
  const { page, seed } = t
  await meWith(t, { roles: ['ROLE_CMS_EDITOR', 'ROLE_USER'], canPublish: false })
  const title = (await t.api.create('/component/titles', { title: 'Title on the page' }))['@id']
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: title })
  await openEditMode(t)

  await page.getByTestId('inline-edit-value').filter({ hasText: 'Title on the page' }).click()
  const input = page.getByTestId('inline-edit-editor')
  await input.press('End')
  await input.fill('Title edited on the page')
  await input.press('Enter')

  await eventually(() => t.rehearsal.writes.find(w => w.method === 'PATCH' && w.path.startsWith(title) && w.body?.title === 'Title edited on the page'), `No PATCH of the draft title: ${JSON.stringify(t.rehearsal.writes)}`)
  const publish = page.getByTestId('component-menu').getByRole('button', { name: /^Publish/ })
  await eventually(async () => await publish.getAttribute('aria-disabled') === 'true', 'Publish is not disabled for a content editor')
  const reason = await publish.evaluate(el => document.getElementById(el.getAttribute('aria-describedby'))?.textContent?.trim())
  expect(reason).toBe('Someone who can publish needs to do this.')
  await t.settle()
  expect(t.rehearsal.writes.filter(w => w.method !== 'GET' && w.path.startsWith(title)).map(w => w.method)).toEqual(['PATCH'])
})

test('153. an admin whose session must now have two-factor sign-in is asked for the password and sets it up over the page, then signs in again with a code and carries on where they were, in edit mode, and one who signs in only with a linked account is signed out and taken to sign in (#657)', async ({ cwa: t }) => {
  const { page, base, settle } = t
  t.allowConsoleErrors(/^Failed to load resource: the server responded with a status of (401|403|422)/)
  let session = 'live'
  let ssoOnly = false
  await page.route(`**${apiPrefix}/me`, async (route) => {
    const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' }
    if (session === 'enrol') {
      return route.fulfill({ status: 403, headers, contentType: 'application/problem+json', body: JSON.stringify({ title: 'An error occurred', status: 403, detail: 'Set up two-factor sign-in to continue.', reason: 'two_factor_enrolment_required' }) })
    }
    if (session === 'refused') {
      return route.fulfill({ status: 401, headers, contentType: 'application/json', body: '{}' })
    }
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), ...SESSION_ME, ...(ssoOnly ? { ssoOnly } : {}) } })
  })
  const { calls: sessionCalls } = await answerSessions(t, () => {
    session = 'refused'
    return [204]
  })
  const { posts } = await answerTwoFactor(t, (method, path, body) => {
    if (path === '/2fa/totp') {
      return body.password === 'admin' ? [200, { otpauthUri: TOTP_URI }] : [422, { violations: [{ propertyPath: 'password', message: 'This value should be the user\'s current password.' }] }]
    }
    if (path === '/2fa/totp/confirm') {
      session = 'refused'
      return [200, { recoveryCodes: ['7KQ2-M9XA', 'P4LD-2WVE'] }]
    }
    if (path === '/login') {
      return [200, { twoFactor: { methods: ['totp', 'recovery'] } }]
    }
    session = 'live'
    return [204]
  })
  await page.clock.install()
  await page.setViewportSize({ width: 1280, height: 900 })
  await openEditMode(t)
  const url = page.url()

  session = 'enrol'
  await page.clock.fastForward('02:40')
  await page.keyboard.press('Shift')
  const overlay = page.getByTestId('session-lock')
  await expect(overlay.getByRole('heading', { level: 1 })).toHaveText('Protect your account')
  await expect(overlay).toContainText('Enter your password, then set up an authenticator app.')
  await expect(page.getByText('Oops! There was a problem.')).toHaveCount(0)
  await settle()
  await sessionShot(page, 'enrolment-password')
  await sessionAtPhoneWidth(page, 'enrolment-password', overlay)
  const password = overlay.locator('input[type="password"]')
  await password.fill('wrong')
  await password.press('Enter')
  await expect(overlay.getByText('This value should be the user\'s current password.')).toBeVisible()
  await password.fill('admin')
  await password.press('Enter')
  await expect(overlay.getByRole('img', { name: 'QR code for your authenticator app', exact: true })).toBeVisible()
  const code = overlay.getByLabel('Code from the app', { exact: true })
  await code.fill('123456')
  await code.press('Enter')
  await expect(overlay.getByTestId('recovery-code')).toHaveCount(2)
  await overlay.getByRole('switch', { name: 'I\'ve saved my recovery codes', exact: true }).click()
  await overlay.getByRole('button', { name: 'Continue', exact: true }).click()

  await expect(overlay.getByRole('heading', { level: 1 })).toHaveText('Sign in again to carry on')
  await expect(overlay).toContainText('Two-factor sign-in is on, so sign in again with your password, then confirm it\'s you.')
  await expect(page.locator('input[name="username"]')).toHaveValue('admin')
  await settle()
  await sessionShot(page, 'enrolment-sign-in')
  await overlay.locator('input[type="password"]').fill('admin')
  await overlay.locator('input[type="password"]').press('Enter')
  const verify = overlay.getByLabel('Authentication code', { exact: true })
  await verify.fill('123456')
  ssoOnly = true
  await verify.press('Enter')
  await expect(overlay).toHaveCount(0)
  expect(page.url()).toBe(url)
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
  expect(posts().map(({ path, body }) => [path, body])).toEqual([
    ['/2fa/totp', { password: 'wrong' }],
    ['/2fa/totp', { password: 'admin' }],
    ['/2fa/totp/confirm', { code: '123456' }],
    ['/login', { username: 'admin', password: 'admin' }],
    ['/2fa/verify', { code: '123456' }],
  ])
  expect(sessionCalls).toEqual([])
  await settle()

  session = 'enrol'
  await page.clock.fastForward('02:40')
  await page.keyboard.press('Shift')
  const leave = overlay.getByRole('button', { name: 'Sign out and sign in again', exact: true })
  await expect(overlay).toContainText('Sign out, then sign in again with your linked account to set it up.')
  await expect(overlay.locator('input[type="password"]')).toHaveCount(0)
  await settle()
  await sessionShot(page, 'enrolment-linked-account')
  await leave.click()
  await expect(page.locator('input[name="username"]')).toBeVisible()
  await expect(overlay).toHaveCount(0)
  const signIn = new URL(page.url())
  expect([signIn.pathname, signIn.searchParams.get('redirect')]).toEqual(['/login', `${new URL(url).pathname}${new URL(url).search}`])
  expect(sessionCalls.map(({ method, path }) => [method, path])).toEqual([['POST', '/logout']])
  await settle()
})

async function sampleLayoutTexts(page, frames) {
  await page.evaluate((frames) => {
    const texts = () => {
      const layout = document.querySelector('[data-cwa-page-area]').parentElement
      const found = []
      const walker = document.createTreeWalker(layout, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(node)
        const box = range.getBoundingClientRect()
        const text = node.textContent.trim()
        if (text && box.width && box.height && getComputedStyle(node.parentElement).visibility !== 'hidden') {
          found.push(`${text.slice(0, 40)} at ${Math.round(box.top + scrollY)}`)
        }
      }
      return found
    }
    const before = texts()
    window.__texts = { frames: 0, missing: [] }
    const sample = () => {
      window.__texts.frames++
      const now = new Set(texts())
      window.__texts.missing.push(...before.filter(text => !now.has(text)).map(text => `${text} in frame ${window.__texts.frames}`))
      if (window.__texts.frames < frames) {
        requestAnimationFrame(sample)
      }
    }
    requestAnimationFrame(sample)
  }, frames)
}

async function sampledLayoutTexts(page, frames) {
  await eventually(() => page.evaluate(frames => window.__texts.frames >= frames, frames), `Fewer than ${frames} frames were painted`)
  return page.evaluate(() => window.__texts.missing)
}

test('154. on a phone, entering and leaving edit mode never removes or moves any of the page\'s text in any frame (#647)', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}${seed.paths.home}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  await settle()

  await sampleLayoutTexts(page, 45)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const entering = await sampledLayoutTexts(page, 45)
  assert(entering.length === 0, `Entering edit mode removed or moved: ${[...new Set(entering)].join(', ')}`)
  await page.locator('.ProseMirror').filter({ hasText: texts.source }).first().waitFor()
  await settle()

  await sampleLayoutTexts(page, 45)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  const leaving = await sampledLayoutTexts(page, 45)
  assert(leaving.length === 0, `Leaving edit mode removed or moved: ${[...new Set(leaving)].join(', ')}`)
})

test('156. entering and leaving edit mode never removes or moves the text of a title and rich text on the page in any frame, even on the first press of Edit (#713)', async ({ cwa: t }) => {
  const { page, base, settle, seed } = t
  await seedDrafts(t, { drafted: false })
  await page.goto(`${base}${seed.paths.home}`)
  await page.getByText('Live title', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Edit', exact: true }).waitFor()
  await settle()

  await sampleLayoutTexts(page, 45)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const entering = await sampledLayoutTexts(page, 45)
  assert(entering.length === 0, `Entering edit mode removed or moved: ${[...new Set(entering)].join(', ')}`)
  await page.getByTestId('inline-edit-value').filter({ hasText: 'Live title' }).waitFor()
  await page.locator('.ProseMirror').filter({ hasText: 'Live text' }).first().waitFor()
  await settle()

  await sampleLayoutTexts(page, 45)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  const leaving = await sampledLayoutTexts(page, 45)
  assert(leaving.length === 0, `Leaving edit mode removed or moved: ${[...new Set(leaving)].join(', ')}`)
})

test('157. a click, and on a phone a tap, on a link in rich text being edited puts the cursor in the link, with no link menu, and what is typed goes in it and is saved', async ({ cwa: t }) => {
  const { page, base, seed } = t
  const html = '<p>Opening words</p><p><a href="/elsewhere">linked words</a></p>'
  const draft = await t.api.patch(seed.iris.source, { html })
  t.api.track(draft['@id'])
  const cookies = await page.context().cookies()
  for (const { touch, width, before, typed, linked } of [
    { touch: false, width: 1280, before: 'linked words', typed: '!', linked: 'linked! words' },
    { touch: true, width: 390, before: 'linked! words', typed: '?', linked: 'linked?! words' },
  ]) {
    const context = await page.context().browser().newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 800 }, hasTouch: touch, isMobile: touch })
    await context.addCookies(cookies)
    const tab = await context.newPage()
    const press = locator => touch ? locator.tap() : locator.click()
    const how = touch ? 'tap' : 'click'
    await tab.goto(`${base}${seed.paths.home}`)
    await press(tab.getByRole('button', { name: 'Edit', exact: true }))
    await tab.getByRole('button', { name: 'Done', exact: true }).waitFor()
    await press(tab.getByText('Opening words', { exact: true }).first())
    const editor = tab.locator('.ProseMirror[contenteditable=true]').filter({ hasText: 'Opening words' })
    await editor.waitFor()
    await eventually(() => editor.evaluate(element => element === document.activeElement), `The ${how} on the text did not start editing it`)
    await tab.waitForLoadState('networkidle')
    await eventually(async () => await editor.locator('a').textContent() === before, `The editor does not hold "${before}" before the ${how}`)

    await press(editor.locator('a'))
    await eventually(() => editor.evaluate(element => element === document.activeElement && !!document.getSelection().anchorNode?.parentElement?.closest('a')), `The ${how} on the link did not put the cursor in it`)
    await tab.waitForLoadState('networkidle')
    assert(!(await linkMenu(tab).count()), `The ${how} on the link opened the link menu`)
    assert(new URL(tab.url()).pathname === seed.paths.home, `The ${how} on the link left the page`)

    await editor.locator('a').evaluate(link => document.getSelection().collapse(link.firstChild, 'linked'.length))
    await tab.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const saved = tab.waitForResponse(response => response.request().method() === 'PATCH' && (response.request().postData() ?? '').includes(linked))
    await tab.keyboard.type(typed)
    assert((await saved).ok(), `What was typed in the link after the ${how} was not saved`)
    assert(await editor.locator('a').textContent() === linked, `The link reads ${await editor.locator('a').textContent()}`)
    await tab.waitForLoadState('networkidle')
    await context.close()
  }
})

test('158. an extension\'s groups are real links down the left with their pages as tabs and live counts, beside lists that fit, and below 1024 a section picker takes their place, with nothing wider than the screen', async ({ cwa: t }) => {
  const { page, base, settle } = t
  await page.route(/\/fixture\/(orders|delivery_methods)(\?|$)/, route => route.request().resourceType() === 'document'
    ? route.fallback()
    : route.fulfill({ contentType: 'application/ld+json', body: JSON.stringify({ '@id': '/fixture/orders', '@type': 'Collection', 'totalItems': 0, 'member': [] }), headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } }))
  const nav = page.getByRole('navigation', { name: 'Ecommerce', exact: true })
  const picker = page.getByTestId('side-nav-picker')
  const tab = name => page.getByRole('tab', { name, exact: true })
  const at = async (path, section) => {
    await eventually(() => new URL(page.url()).pathname === `/_cwa/fixture/${path}`, `The page is ${page.url()}, not ${path}`)
    await eventually(async () => (await nav.locator('[aria-current=true]').textContent()).trim().startsWith(section), `${section} is not the current link on ${path}`)
  }
  const fits = async what => assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${what} is wider than the screen`)

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${base}/_cwa/fixture`)
  await at('orders', 'Sales')
  await nav.getByRole('link', { name: 'Sales 2', exact: true }).waitFor()
  await tab('Delivery 2').waitFor()
  assert(!await picker.isVisible(), 'The section picker shows beside the menu at 1280')
  const [menuBox, tabBox, listBox] = await Promise.all([nav.boundingBox(), page.getByRole('tablist').boundingBox(), page.getByTestId('list-toolbar').boundingBox()])
  assert(menuBox.x + menuBox.width < tabBox.x && Math.abs(menuBox.y - tabBox.y) < 2, `The menu at ${JSON.stringify(menuBox)} is not beside the tabs at ${JSON.stringify(tabBox)}`)
  assert(listBox.y >= tabBox.y + tabBox.height, 'The list is not under the tabs')
  await fits('The area at 1280')
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/groups-1280.png` })

  await page.evaluate(() => window.dispatchEvent(new Event('fixture:delivery-waiting')))
  await tab('Delivery 3').click()
  await at('delivery', 'Sales')
  await nav.getByRole('link', { name: 'Sales 3', exact: true }).waitFor()
  await nav.getByRole('link', { name: 'Catalogue', exact: true }).press('Enter')
  await eventually(() => new URL(page.url()).pathname.startsWith('/_cwa/fixture/products'), 'The Catalogue link did not open its page')
  await eventually(async () => await page.getByRole('tab').count() === 0, 'A section with one page has a tab')
  await settle()
  await page.goBack()
  await at('delivery', 'Sales')
  assert(await tab('Delivery 3').getAttribute('aria-selected') === 'true', 'Back did not select the Delivery tab')

  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await settle()
    await fits(`The area at ${width}`)
    assert(await nav.isVisible() === (width >= 1024) && await picker.isVisible() === (width < 1024), `At ${width} the menu and the section picker are not one or the other`)
    process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/groups-${width}.png` })
  }
  await picker.click()
  await page.getByTestId('kit-menu-sheet').waitFor()
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/groups-390-open.png` })
  await page.getByRole('menuitem', { name: 'Catalogue', exact: true }).click()
  await eventually(() => new URL(page.url()).pathname.startsWith('/_cwa/fixture/products'), 'Choosing Catalogue did not open its page')
  await eventually(async () => (await picker.textContent()).includes('Catalogue'), 'The picker does not name the open section')
  await settle()
})

test('159. a list\'s status and role dropdowns filter it from the address, turn blue while chosen, survive leaving and going Back, and clear together, on a phone too', async ({ cwa: t }) => {
  const { page, base, settle } = t
  const asked = []
  const list = (url, member, variables) => {
    const query = new URL(url).searchParams
    asked.push(Object.fromEntries(query))
    const kept = query.get('roleLevel') || query.get('routeStatus') === 'ended' ? [] : member
    return JSON.stringify({ '@type': 'Collection', 'totalItems': kept.length, 'member': kept, 'search': { mapping: variables.map(variable => ({ variable })) } })
  }
  const answer = (pattern, member, variables) => page.route(pattern, route => route.request().resourceType() === 'document'
    ? route.fallback()
    : route.fulfill({ contentType: 'application/ld+json', body: list(route.request().url(), member, variables), headers: { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } }))
  await answer(/\/_\/pages\?/, [{ '@id': '/_/pages/1', '@type': 'Page', 'reference': 'Home', 'isTemplate': false, 'uiComponent': 'CwaPagePrimaryPageTemplate' }], ['search', 'routeStatus'])
  await answer(/\/users\?/, [{ '@id': '/users/1', '@type': 'User', 'username': 'reader', 'roles': ['ROLE_USER'], 'enabled': true, 'emailAddressVerified': true }], ['search', 'accountStatus', 'roleLevel'])
  const choice = name => page.getByRole('combobox', { name, exact: true })
  const fill = name => choice(name).evaluate(element => getComputedStyle(element).backgroundColor)
  const has = async (key, value) => eventually(() => new URL(page.url()).searchParams.get(key) === value, `${key} is not ${value} in ${page.url()}`)
  const fits = async what => assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${what} is wider than the screen`)
  const clear = page.getByTestId('list-clear-choices')

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${base}/_cwa/pages`)
  await page.getByTestId('list-row').waitFor()
  const plain = await fill('Status')
  await choice('Status').click()
  await page.getByRole('option', { name: 'Not live', exact: true }).click()
  await has('routeStatus', 'not_live')
  await eventually(() => asked.at(-1).routeStatus === 'not_live', 'The list was not asked for pages that are not live')
  await page.mouse.move(5, 700)
  await eventually(async () => await fill('Status') !== plain, 'The chosen status does not change colour')
  await clear.waitFor()
  await fits('Pages at 1280')
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/filters-pages.png` })

  await page.goto(`${base}/_cwa/users?accountStatus=active`)
  await page.getByTestId('list-row').waitFor()
  assert((await choice('Status').textContent()).trim() === 'Active', 'The status in the address is not chosen')
  await choice('Role').click()
  await page.getByRole('option', { name: 'Content editor', exact: true }).click()
  await page.getByText('No users match these filters.').waitFor()
  assert(asked.at(-1).roleLevel === 'editor' && asked.at(-1).accountStatus === 'active', `The list was asked ${JSON.stringify(asked.at(-1))}`)
  await page.goto(`${base}/_cwa/layouts`)
  await page.getByRole('heading', { name: 'Layouts' }).waitFor()
  await settle()
  await page.goBack()
  await page.getByText('No users match these filters.').waitFor()
  assert((await choice('Role').textContent()).trim() === 'Content editor', 'Back lost the role')

  await page.setViewportSize({ width: 390, height: 844 })
  await settle()
  await fits('Users at 390')
  process.env.FONT_SHOTS && await page.screenshot({ path: `${process.env.FONT_SHOTS}/filters-users-390.png` })
  await clear.click()
  await page.getByTestId('list-row').waitFor()
  assert(!new URL(page.url()).search.match(/accountStatus|roleLevel/), `Clear filters left ${page.url()}`)
  assert(!await clear.isVisible(), 'Clear filters shows with nothing chosen')
  await settle()
})

test('160. on a phone, Edit in a link\'s menu puts the cursor in the link with one scroll at most, and tapping the selected text again never scrolls the page', async ({ cwa: t }) => {
  const { page, base, seed } = t
  const filler = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i + 1} of a text taller than the screen</p>`)
  const html = [...filler.slice(0, 15), '<p><a href="/elsewhere">linked words</a></p>', ...filler.slice(15)].join('')
  const draft = await t.api.patch(seed.iris.source, { html })
  t.api.track(draft['@id'])
  const context = await page.context().browser().newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })
  await context.addCookies(await page.context().cookies())
  const tab = await context.newPage()
  await tab.addInitScript(() => {
    window.__scrolls = []
    const scrollBy = window.scrollBy.bind(window)
    window.scrollBy = (...args) => {
      typeof args[0] === 'object' && window.__scrolls.push(args[0].top)
      scrollBy(...args)
    }
  })
  const scrolls = () => tab.evaluate(() => window.__scrolls.splice(0))
  const centre = async (locator) => {
    await locator.evaluate(element => window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top - 400))
    await tab.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  await tab.goto(`${base}${seed.paths.home}`)
  await tab.getByRole('button', { name: 'Edit', exact: true }).tap()
  await tab.getByRole('button', { name: 'Done', exact: true }).waitFor()
  await tab.waitForLoadState('networkidle')

  const link = tab.getByRole('link', { name: 'linked words', exact: true }).first()
  await centre(link)
  await link.tap()
  await tab.getByTestId('link-menu-edit').waitFor()
  await scrolls()
  await tab.getByTestId('link-menu-edit').tap()
  const editor = tab.locator('.ProseMirror[contenteditable=true]').filter({ hasText: 'linked words' })
  await eventually(() => editor.evaluate(element => element === document.activeElement && !!document.getSelection().anchorNode?.parentElement?.closest('a')), 'Edit did not put the cursor in the link')
  await tab.waitForLoadState('networkidle')
  const made = await scrolls()
  assert(made.length <= 1, `Edit scrolled the page ${made.length} times: ${JSON.stringify(made)}`)
  const { y } = await editor.locator('a').boundingBox()
  assert(y > 0 && y < 600, `The link is at ${y} after Edit, off the screen or under the bar`)

  await editor.evaluate(element => element.blur())
  await tab.getByTestId('manager-bar').waitFor()
  await centre(editor.getByText('Paragraph 25 of', { exact: false }))
  await scrolls()
  await editor.getByText('Paragraph 25 of', { exact: false }).tap()
  await eventually(() => editor.evaluate(element => element === document.activeElement && document.getSelection().anchorNode?.textContent.startsWith('Paragraph 25')), 'Tapping the selected text again did not move the cursor there')
  await tab.waitForLoadState('networkidle')
  assert(!(await scrolls()).length, 'Tapping the selected text again scrolled the page')
  await context.close()
})

test('161. an action refused in an open dialog says why above the dialog, and its Dismiss closes only the message, on a phone too', async ({ cwa: t }) => {
  const { page, base, settle, allowConsoleErrors } = t
  allowConsoleErrors(/409/)
  const headers = { 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'accept,content-type,path,x-cwa-client-id,if-match', 'access-control-allow-methods': 'GET,POST' }
  const order = { '@id': '/fixture/orders/1', '@type': 'Order', 'number': 'ORDER-0001', 'customerEmail': 'reader@example.com', 'state': 'paid', 'total': 2499, 'currency': 'GBP', 'lines': [], '_metadata': { persisted: true } }
  await page.route('**/fixture/orders**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/ld+json', body: JSON.stringify(body), headers })
    if (request.resourceType() === 'document') {
      return route.fallback()
    }
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers })
    }
    if (path.endsWith('/refund')) {
      return json({ '@type': 'Error', 'detail': 'This order was refunded already.' }, 409)
    }
    return json(path.endsWith('/1') ? order : { '@id': '/fixture/orders', '@type': 'Collection', 'totalItems': 1, 'member': [order] })
  })
  await page.goto(`${base}/_cwa/fixture/orders`)
  await page.getByRole('link', { name: 'ORDER-0001' }).click()
  const dialog = page.getByTestId('dialog')
  const toast = page.locator('[data-toast-id]').filter({ hasText: 'This order was refunded already.' })
  const desktop = page.viewportSize()
  for (const size of [desktop, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await dialog.getByTestId('fixture-order-refund').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Refund', exact: true }).click()
    await toast.waitFor()
    await eventually(() => toast.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      return [0.1, 0.5, 0.9].every(x => [0.1, 0.5, 0.9].every(y => element.contains(document.elementFromPoint(left + width * x, top + height * y))))
    }), `At ${size.width}px the message is covered`)
    await toast.getByLabel('Dismiss', { exact: true }).click()
    await toast.waitFor({ state: 'detached' })
    await settle()
    assert(await dialog.isVisible(), `At ${size.width}px Dismiss closed the dialog`)
  }
})

test('162. a page made at the address of a 404 appears by itself for an editor, and for a visitor once it is live and they press Update, and what is added to it then does the same', async ({ cwa: t }) => {
  const { page, base, seed, rehearsal, settle, allowConsoleErrors } = t
  allowConsoleErrors(/404/)
  const path = `/e2e-${rehearsal.token}-new`
  const context = await page.context().browser().newContext({ ignoreHTTPSErrors: true, viewport: page.viewportSize() })
  const visitor = await context.newPage()
  const missing = viewer => viewer.getByRole('heading', { name: 'This Page Doesn’t Exist' })
  const update = visitor.getByTestId('outdated-content-notice').getByRole('button', { name: 'Update' })
  const connected = viewer => eventually(() => viewer.evaluate(() => document.querySelector('#__nuxt').__vue_app__?.$nuxt.$cwa.storage.stores.mercure.useStore().connected), 'The 404 page is not listening for updates')
  for (const viewer of [page, visitor]) {
    const response = await viewer.goto(`${base}${path}`)
    assert(response.status() === 404, `The missing page answered ${response.status()}`)
    await missing(viewer).waitFor()
    await connected(viewer)
  }
  await settle()

  const created = await t.api.create('/_/pages', { reference: `e2e-${rehearsal.token}-new`, title: 'E2E new page', layout: seed.iris.layout, uiComponent: 'CwaPagePrimaryPageTemplate', isTemplate: false })
  const group = await t.api.create('/_/component_groups', { reference: `primary_${created['@id']}`, location: created['@id'], pages: [created['@id']] })
  const first = await t.api.create('/_/component_positions', { componentGroup: group['@id'], component: seed.iris.pageAOther })
  const route = await t.api.create('/_/routes', { path, name: `e2e-${rehearsal.token}-new`, page: created['@id'] })
  t.publish(route)

  await page.getByText(texts.pageAOther, { exact: true }).waitFor()
  await missing(page).waitFor({ state: 'detached' })
  await update.waitFor()
  await missing(visitor).waitFor()
  await update.click()
  await visitor.getByText(texts.pageAOther, { exact: true }).waitFor()
  await missing(visitor).waitFor({ state: 'detached' })
  await update.waitFor({ state: 'detached' })
  await settle()

  const second = await t.api.create('/_/component_positions', { componentGroup: group['@id'], component: seed.iris.third })
  t.publish({ ...await t.api.get(group['@id']), componentPositions: [first['@id'], second['@id']] })
  await page.getByText(texts.third, { exact: true }).waitFor()
  await update.waitFor()
  assert(!await visitor.getByText(texts.third, { exact: true }).isVisible(), 'The visitor got the new component without pressing Update')
  await update.click()
  await visitor.getByText(texts.third, { exact: true }).waitFor()
  await settle()
  await context.close()
})

test('163. the History tab shows a title\'s earlier versions on the page one at a time without saving anything, Escape brings the current one back, and Restore puts the one on the page into its draft, on a phone too (#646)', async ({ cwa: t }) => {
  const { page, seed } = t
  const title = (await t.api.create('/component/titles', { title: 'First wording' }))['@id']
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: title })
  await t.api.patch(title, { title: 'Second wording' })
  await t.api.patch(title, { publishedAt: 'now' })
  await t.api.patch(`${title}?published=true`, { title: 'Third wording' })
  await openEditMode(t)

  const heading = text => page.getByRole('heading', { level: 1 }).filter({ hasText: text })
  const bar = page.getByTestId('manager-bar')
  const tab = name => page.getByRole('tab', { name, exact: true })
  const older = page.getByRole('button', { name: 'Previous version', exact: true })
  const barHeight = async () => Math.round((await settledBox(bar)).height)
  await page.getByTestId('inline-edit-value').filter({ hasText: 'Third wording' }).click()
  await page.getByTestId('component-menu').waitFor()
  const height = await barHeight()
  await tab('History').click()
  await page.getByTestId('version-details').filter({ hasText: 'Current version' }).waitFor()
  await t.settle()
  expect(t.rehearsal.writes).toEqual([])

  const desktop = page.viewportSize()
  for (const size of [desktop, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await older.click()
    await heading('Second wording').waitFor()
    await page.getByTestId('item-position').filter({ hasText: '2 of 3' }).waitFor()
    await older.click()
    await page.getByTestId('item-position').filter({ hasText: '1 of 3' }).waitFor()
    await heading('First wording').waitFor()
    assert(await heading('Third wording').count() === 0, 'The current title is still on the page beside the earlier one')
    const shown = page.getByTestId('version-viewing')
    await shown.waitFor({ state: 'attached' })
    size === desktop && expect(await barHeight()).toBe(height)
    const back = await page.getByTestId('version-back').boundingBox()
    const restore = await page.getByTestId('version-restore').boundingBox()
    assert(back.x >= 0 && restore.x + restore.width <= size.width && back.x + back.width <= restore.x + 1, `At ${size.width}px the two buttons do not fit: ${JSON.stringify({ back, restore })}`)
    await tab('Title').click()
    const field = managerPanel(page).getByRole('textbox', { name: 'Title' })
    expect(await field.inputValue()).toBe('First wording')
    expect(await field.isDisabled()).toBe(true)
    await page.keyboard.press('Escape')
    await heading('Third wording').waitFor()
    expect(await field.inputValue()).toBe('Third wording')
    expect(await field.isDisabled()).toBe(false)
    await tab('History').click()
  }
  await t.settle()
  expect(t.rehearsal.writes).toEqual([])
  await page.setViewportSize(desktop)

  await older.click()
  await heading('Second wording').waitFor()
  await page.getByTestId('version-restore').click()
  await page.getByRole('alertdialog').getByText('It comes back as a draft. Visitors see it only once it is published.').waitFor()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore this version', exact: true }).click()
  await page.getByTestId('version-viewing').waitFor({ state: 'detached' })
  await heading('Second wording').waitFor()
  await t.settle()
  expect(t.rehearsal.writes.map(w => w.method)).toEqual(['POST'])
  expect((await t.api.get(`${title}?published=true`)).title).toBe('Third wording')
  await tab('Title').click()
  const restored = managerPanel(page).getByRole('textbox', { name: 'Title' })
  expect(await restored.inputValue()).toBe('Second wording')
  expect(await restored.isDisabled()).toBe(false)
})

test('164. Delete moves a component to Trash with Undo, Site settings\' Trash puts it back in its old place, and when that place is full Choose a new place puts it on another page', async ({ cwa: t }) => {
  const { page, base, seed, settle, rehearsal, allowConsoleErrors } = t
  allowConsoleErrors(/status of 409/, notFoundResource)
  const position = seed.positions.aOther
  const text = page.getByText(texts.pageAOther, { exact: true })
  const row = page.getByTestId('trash-row').filter({ hasText: seed.paths.home })
  const writes = () => rehearsal.writes.filter(({ path }) => path.includes('component_positions')).map(({ method, path }) => `${method} ${path}`)
  const openTrash = async () => {
    await page.goto(`${base}/_cwa/settings#trash`)
    await row.waitFor()
    await settle()
  }
  const deleteIt = async () => {
    await page.getByRole('tab', { name: 'Info', exact: true }).click()
    await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByText(/ moved to Trash$/).waitFor()
    await text.waitFor({ state: 'detached' })
  }

  await openEditMode(t)
  await select(page, texts.pageAOther)
  await deleteIt()
  await page.getByTestId('component-menu').waitFor({ state: 'detached' })
  assert(await page.getByRole('alertdialog').count() === 0, 'Delete asked before moving it to Trash')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await text.waitFor()
  await page.getByTestId('component-menu').waitFor()
  expect(writes()).toEqual([`POST ${position}/bin`, `POST ${position}/restore`])
  assert(await sourceAbove(page, texts.pageAOther), 'It did not come back below the component it was under')
  await settle()

  await deleteIt()
  await openTrash()
  await row.getByText('From E2E page a', { exact: false }).waitFor()
  await row.getByText('Deleted by admin on', { exact: false }).waitFor()
  await row.getByRole('button', { name: /^Restore / }).click()
  await row.waitFor({ state: 'detached' })
  await page.goto(`${base}${seed.paths.home}`)
  await text.waitFor()
  assert(await sourceAbove(page, texts.pageAOther), 'It did not come back below the component it was under')

  await openEditMode(t)
  await select(page, texts.pageAOther)
  await deleteIt()
  await t.api.patch(seed.iris.pageAGroup, { maxComponents: 1 })
  await openTrash()
  await row.getByRole('button', { name: /^Restore / }).click()
  await row.getByText('Its old place is full.', { exact: true }).waitFor()
  await row.getByRole('button', { name: /^Choose a new place/ }).click()
  await page.getByTestId('clone-mode-bar').waitFor()
  await expectPath(page, seed.paths.home)
  assert(await page.getByTestId('clone-mode-cancel').evaluate(el => el === document.activeElement), 'Cancel in the Moving bar does not have the focus')
  await arriveForPlacing(t, 'Second', texts.pageBOther)
  await placeInMove(page, texts.pageBOther, 'Add after')
  const move = await moveWrite(t)
  assertMove(move, seed.iris.pageAOther, { from: { componentPosition: position }, to: { componentGroup: seed.iris.pageBGroup, after: seed.positions.bOther } })
  await text.waitFor()
  await settle()
  await page.goto(`${base}/_cwa/settings#trash`)
  await page.getByTestId('trash').waitFor()
  await settle()
  assert(await row.count() === 0, 'It is still in Trash after being moved out of it')
})

test('165. a component with unpublished changes goes to Trash with its draft, and Undo and Site settings\' Trash both bring the draft back in its place, with the live version unchanged', async ({ cwa: t }) => {
  const { page, base, seed, settle, rehearsal } = t
  t.allowConsoleErrors(notFoundResource)
  const draftText = 'Page A target component, unpublished'
  const draft = await t.api.patch(seed.iris.pageAOther, { html: `<p>${draftText}</p>` })
  t.api.track(draft['@id'])
  const position = seed.positions.aOther
  const shown = page.getByText(draftText, { exact: true })
  const row = page.getByTestId('trash-row').filter({ hasText: seed.paths.home })
  const deletes = () => rehearsal.writes.filter(({ method }) => method === 'DELETE').map(({ path }) => path)
  const moveIt = async () => {
    await page.getByRole('tab', { name: 'Info', exact: true }).click()
    await page.getByTestId('component-delete').getByRole('button', { name: 'Delete', exact: true }).click()
    const dialog = page.getByRole('alertdialog')
    await dialog.getByText('It has unpublished changes.').waitFor()
    await dialog.getByRole('button', { name: 'Move to Trash', exact: true }).click()
    await page.getByText(/ moved to Trash$/).waitFor()
    await shown.waitFor({ state: 'detached' })
    assert(await page.getByText(texts.pageAOther, { exact: true }).count() === 0, 'The live version is still on the page')
  }
  const cameBack = async () => {
    await shown.waitFor()
    await settle()
    assert(await sourceAbove(page, draftText), 'It did not come back below the component it was under')
    assert(await page.getByText(texts.pageAOther, { exact: true }).count() === 0, 'The live version came back in place of the draft')
  }

  await openEditMode(t)
  await select(page, draftText)
  await moveIt()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await cameBack()

  await moveIt()
  await page.goto(`${base}/_cwa/settings#trash`)
  await row.waitFor()
  await settle()
  await row.getByRole('button', { name: /^Restore / }).click()
  await row.waitFor({ state: 'detached' })
  await openEditMode(t)
  await cameBack()

  expect(rehearsal.writes.filter(({ path }) => path.startsWith(position)).map(({ method, path }) => `${method} ${path}`)).toEqual([`POST ${position}/bin`, `POST ${position}/restore`, `POST ${position}/bin`, `POST ${position}/restore`])
  assert(!deletes().length, `Something was deleted for good: ${deletes().join(', ')}`)
  const live = await t.api.get(`${seed.iris.pageAOther}?published=true`)
  assert(live.html === `<p>${texts.pageAOther}</p>`, `The live version now holds ${live.html}`)
})

test('166. outside edit mode the list of unpublished drafts opens one never published on the page, and one in the layout, in edit mode and selected', async ({ cwa: t }) => {
  const { page, base, seed, settle } = t
  const pageText = 'A draft on the page, never published'
  const inPage = await t.api.create('/component/html_contents', { html: `<p>${pageText}</p>` })
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.pageAGroup, component: inPage['@id'] })
  const inLayout = await t.api.create('/component/navigation_links', { label: 'Draft link', rawPath: '/draft-link' })
  await t.api.create('/_/component_positions', { componentGroup: seed.iris.topGroup, component: inLayout['@id'] })
  const count = page.getByTestId('unpublished-count')
  const option = name => page.getByRole('menuitem', { name })
  const choose = async (name, { layout = false } = {}) => {
    await page.goto(`${base}${seed.paths.home}`)
    await count.waitFor()
    await settle()
    assert(await count.innerText() === '2', `The count reads ${await count.innerText()}`)
    assert(await page.getByRole('button', { name: 'Edit', exact: true }).isVisible(), 'The page opened in edit mode')
    await count.click()
    await option(name).click()
    await page.getByRole('button', { name: 'Done', exact: true }).waitFor()
    layout && await dialogWith(page, 'Edit the shared layout?').getByRole('button', { name: 'Edit layout', exact: true }).click()
    await page.getByTestId('component-menu').waitFor()
    await settle()
    assert(new URL(page.url()).pathname === seed.paths.home, `Choosing it left the page for ${page.url()}`)
  }

  await choose(/^Body Text\s*Draft$/)
  await page.locator('.ProseMirror[contenteditable=true]').filter({ hasText: pageText }).waitFor()

  await choose(/in the layout/, { layout: true })
  await page.getByTestId('path-selector').filter({ hasText: /Link/ }).waitFor()
})

async function placedTitle(t, wording) {
  const title = (await t.api.create('/component/titles', { title: wording, publishedAt: 'now' }))['@id']
  await t.api.create('/_/component_positions', { componentGroup: t.seed.iris.pageAGroup, component: title })
  return title
}

async function openTitleHistory(t, wording) {
  const { page } = t
  await openEditMode(t)
  await page.getByTestId('inline-edit-value').filter({ hasText: wording }).click()
  await page.getByTestId('component-menu').waitFor()
  await page.getByRole('tab', { name: 'History', exact: true }).click()
  await page.getByTestId('version-details').filter({ hasText: 'Current version' }).waitFor()
  await t.settle()
}

async function stepBackTo(t, wording) {
  const { page } = t
  const older = page.getByRole('button', { name: 'Previous version', exact: true })
  const heading = page.getByRole('heading', { level: 1 }).filter({ hasText: wording })
  for (let step = 0; step < 6 && !await heading.count(); step++) {
    await older.click()
    await page.getByTestId('version-viewing').filter({ hasText: 'Viewing the version from' }).waitFor()
    await t.settle()
  }
  await heading.waitFor()
}

async function restoreViewedVersion(t) {
  const { page } = t
  const restore = page.getByTestId('version-restore')
  assert(await restore.isEnabled(), `Restore is disabled: ${await restore.getAttribute('aria-disabled')}`)
  await restore.click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByText('It comes back as a draft. Visitors see it only once it is published.').waitFor()
  await confirm.getByRole('button', { name: 'Restore this version', exact: true }).click()
  await page.getByTestId('version-viewing').waitFor({ state: 'detached' })
  await t.settle()
}

test('167. after a draft is edited and published, the History tab steps back to the wording from before the edit, what changed lists the difference, and Restore brings it back as a draft with the live wording unchanged', async ({ cwa: t }) => {
  const { page } = t
  const title = await placedTitle(t, 'Wording before the edit')
  const draft = (await t.api.patch(title, { title: 'Wording after the edit' }))['@id']
  await t.api.patch(draft, { publishedAt: 'now' })
  await openTitleHistory(t, 'Wording after the edit')
  expect(t.rehearsal.writes).toEqual([])

  await stepBackTo(t, 'Wording before the edit')
  assert(await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Wording after the edit' }).count() === 0, 'The published wording is still on the page beside the earlier one')
  await page.getByTestId('version-changes').click()
  const dialog = page.getByTestId('dialog')
  await dialog.getByTestId('history-open-restore').click()
  const change = dialog.getByTestId('history-preview-change')
  await expect(change).toHaveCount(1)
  await expect(change).toContainText('Wording after the edit')
  await expect(change).toContainText('Wording before the edit')
  assert(await dialog.getByTestId('history-preview-nothing').count() === 0, 'The preview says restoring would change nothing')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  await restoreViewedVersion(t)
  expect(t.rehearsal.writes.map(w => w.method)).toEqual(['POST'])
  await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Wording before the edit' }).waitFor()
  expect((await t.api.get(`${title}?published=true`)).title).toBe('Wording after the edit')
  await page.getByRole('tab', { name: 'Title', exact: true }).click()
  expect(await managerPanel(page).getByRole('textbox', { name: 'Title' }).inputValue()).toBe('Wording before the edit')
})

test('168. while a draft is unpublished, the History tab restores the live wording from before it into the draft, leaving the live wording as it is', async ({ cwa: t }) => {
  const { page } = t
  const title = await placedTitle(t, 'First live wording')
  await t.api.patch(`${title}?published=true`, { title: 'Second live wording' })
  await t.api.patch(title, { title: 'Draft wording' })
  await openTitleHistory(t, 'Draft wording')

  await stepBackTo(t, 'First live wording')
  await restoreViewedVersion(t)
  expect(t.rehearsal.writes.map(w => w.method)).toEqual(['POST'])
  await page.getByRole('heading', { level: 1 }).filter({ hasText: 'First live wording' }).waitFor()
  expect((await t.api.get(`${title}?published=true`)).title).toBe('Second live wording')
  await page.getByRole('tab', { name: 'Title', exact: true }).click()
  expect(await managerPanel(page).getByRole('textbox', { name: 'Title' }).inputValue()).toBe('First live wording')
})

test('169. a live component edited with no draft steps back one version to its earlier wording, and Restore brings that back as a draft', async ({ cwa: t }) => {
  const { page } = t
  const title = await placedTitle(t, 'Earlier live wording')
  await t.api.patch(`${title}?published=true`, { title: 'Current live wording' })
  await openTitleHistory(t, 'Current live wording')

  await page.getByRole('button', { name: 'Previous version', exact: true }).click()
  await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Earlier live wording' }).waitFor()
  await page.getByTestId('item-position').filter({ hasText: '1 of 2' }).waitFor()
  await restoreViewedVersion(t)
  expect(t.rehearsal.writes.map(w => w.method)).toEqual(['POST'])
  await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Earlier live wording' }).waitFor()
  expect((await t.api.get(`${title}?published=true`)).title).toBe('Current live wording')
})
