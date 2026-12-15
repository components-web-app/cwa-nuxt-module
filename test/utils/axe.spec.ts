// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { axe, axeBehindModal } from './axe'

afterEach(() => {
  document.body.innerHTML = ''
})

function pageBehindModal(extra = '') {
  document.body.innerHTML = `<div aria-hidden="true"><button type="button">Behind</button></div><div><button type="button">Inside</button>${extra}</div>`
}

describe('axeBehindModal', () => {
  test('accepts focusable content a modal has hidden from assistive technology, which plain axe reports', async () => {
    pageBehindModal()

    expect((await axe(document.body)).violations.map(violation => violation.id)).toContain('aria-hidden-focus')
    expect(await axeBehindModal(document.body)).toHaveNoViolations()
  })

  test('still reports every other violation', async () => {
    pageBehindModal('<img src="x.png">')

    expect((await axeBehindModal(document.body)).violations.map(violation => violation.id)).toEqual(['image-alt'])
  })
})
