import { describe, expect, test } from 'vitest'
import { decideEditClick, decidePageFieldClick } from './edit-click'
import type { EditClick, EditClickState, PageFieldClick, PageFieldClickState } from './edit-click'

const click: EditClickState = { pressedElsewhere: false, populating: false, link: false, keyboard: false, cloning: false }

describe('decideEditClick', () => {
  test.each<[string, Partial<EditClickState>, EditClick]>([
    ['a click on a component selects it', {}, 'select'],
    ['a click on a link opens the link menu', { link: true }, 'link'],
    ['a click in clone mode places the clone', { cloning: true }, 'place'],
    ['a click on a link in clone mode places the clone', { cloning: true, link: true }, 'place'],
    ['a drag from another component changes nothing', { pressedElsewhere: true }, 'ignore'],
    ['a drag onto a link changes nothing', { pressedElsewhere: true, link: true }, 'ignore'],
    ['a drag in clone mode places nothing', { pressedElsewhere: true, cloning: true }, 'ignore'],
    ['a drag while the stack is being filled still selects', { pressedElsewhere: true, populating: true }, 'select'],
    ['a keyboard click on a link opens the link menu, since nothing was pressed', { pressedElsewhere: true, link: true, keyboard: true }, 'link'],
    ['a keyboard click elsewhere than a link changes nothing', { pressedElsewhere: true, keyboard: true }, 'ignore'],
    ['a keyboard click on a link in clone mode places the clone', { pressedElsewhere: true, link: true, keyboard: true, cloning: true }, 'place'],
  ])('%s', (_, state, expected) => {
    expect(decideEditClick({ ...click, ...state })).toBe(expected)
  })
})

const fieldClick: PageFieldClickState = { ownControl: false, link: false, keyboard: false, selectingText: false, pressedElsewhere: false }

describe('decidePageFieldClick', () => {
  test.each<[string, Partial<PageFieldClickState>, PageFieldClick]>([
    ['a click on a marked element opens the page settings', {}, 'open'],
    ['a click on a link in it opens the link menu', { link: true }, 'link'],
    ['a button or field inside does its own job', { ownControl: true }, 'none'],
    ['a button inside does its own job from the keyboard too', { ownControl: true, keyboard: true }, 'none'],
    ['a click that selects text opens nothing', { selectingText: true }, 'none'],
    ['a click that selects text on a link opens nothing', { selectingText: true, link: true }, 'none'],
    ['a drag from elsewhere opens nothing', { pressedElsewhere: true }, 'none'],
    ['a keyboard click opens the page settings whatever was pressed or selected', { keyboard: true, pressedElsewhere: true, selectingText: true }, 'open'],
    ['a keyboard click on a link opens the link menu', { keyboard: true, link: true, pressedElsewhere: true }, 'link'],
  ])('%s', (_, state, expected) => {
    expect(decidePageFieldClick({ ...fieldClick, ...state })).toBe(expected)
  })
})
