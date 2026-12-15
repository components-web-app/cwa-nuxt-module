import { afterEach, describe, expect, test } from 'vitest'
import { createKitCss } from './kit-css'

function mount(html: string) {
  document.body.innerHTML = html
  return document.body.firstElementChild!
}

function target() {
  return document.querySelector('[data-target]')!
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('rules nested in at-rules', () => {
  test('a rule inside a media query that holds applies, one that does not hold is ignored', () => {
    const { shownColour } = createKitCss(`
.a {
  color: var(--cwa-color-fg);
}
@media (width >= 40rem) {
  .a {
    color: var(--cwa-color-accent-fg);
  }
}
@media (width < 40rem) {
  .a {
    color: var(--cwa-color-danger-fg);
  }
}`)
    mount('<p class="a" data-target>x</p>')

    expect(window.innerWidth).toBeGreaterThanOrEqual(640)
    expect(shownColour(target())).toBe('accent-fg')
  })

  test('a declaration nested in @supports inside a rule overrides the fallback before it', () => {
    const { shownFill } = createKitCss(`
.blur {
  background-color: var(--cwa-color-dark);
  @supports (color: color-mix(in lab, red, red)) {
    background-color: var(--cwa-color-surface-menu);
  }
}`)
    mount('<div class="blur" data-target></div>')

    expect(shownFill(target())).toBe('surface-menu')
  })

  test('a negated @supports fallback is ignored, as in the evergreen browsers the kit targets', () => {
    const { shownFill } = createKitCss(`
.glass {
  background-color: var(--cwa-color-surface);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass {
    background-color: var(--cwa-color-dark);
  }
}
@supports ((-webkit-hyphens: none) and (not (margin-trim: block))) or ((-moz-orient: inline) and (not (color:rgb(from red r g b)))) {
  .glass {
    background-color: var(--cwa-color-danger);
  }
}`)
    mount('<div class="glass" data-target></div>')

    expect(shownFill(target())).toBe('surface')
  })

  test('a container query never applies, since there is no layout to measure', () => {
    const { shownColour } = createKitCss(`
.a {
  color: var(--cwa-color-fg);
}
@container (width >= 1px) {
  .a {
    color: var(--cwa-color-danger-fg);
  }
}`)
    mount('<p class="a" data-target>x</p>')

    expect(shownColour(target())).toBe('fg')
  })

  test('keyframes are not rules', () => {
    const { shownColour } = createKitCss(`
@keyframes pulse {
  from {
    color: var(--cwa-color-danger-fg);
  }
}
p {
  color: var(--cwa-color-fg);
}`)
    mount('<p data-target>x</p>')

    expect(shownColour(target())).toBe('fg')
  })

  test('nested selectors resolve against their parent, with and without &', () => {
    const { shownColour } = createKitCss(`
.popover {
  &[data-side='top'] {
    color: var(--cwa-color-accent-fg);
  }
  a {
    color: var(--cwa-color-fg-secondary);
  }
}`)
    mount('<div><div class="popover" data-side="top" data-target><a href="#">x</a></div><a id="outside" href="#">y</a></div>')

    expect(shownColour(target())).toBe('accent-fg')
    expect(shownColour(document.querySelector('.popover a')!)).toBe('fg-secondary')
    expect(shownColour(document.querySelector('#outside')!)).toBeUndefined()
  })

  test('a selector list split across lines applies to each selector', () => {
    const { shownColour } = createKitCss(`
.a,
.b {
  color: var(--cwa-color-fg-muted);
}`)
    mount('<p class="b" data-target>x</p>')

    expect(shownColour(target())).toBe('fg-muted')
  })

  test('an unlayered rule beats a layered one of higher specificity, and later layers beat earlier ones', () => {
    const { shownColour } = createKitCss(`
@layer base, components;
@layer components {
  #id.a.b {
    color: var(--cwa-color-danger-fg);
  }
  p {
    color: var(--cwa-color-fg-secondary);
  }
}
@layer base {
  #id.a.b.c {
    color: var(--cwa-color-danger);
  }
}
.a {
  color: var(--cwa-color-fg);
}`)
    mount('<div><p id="id" class="a b c" data-target>x</p><p id="other">y</p></div>')

    expect(shownColour(target())).toBe('fg')
    expect(shownColour(document.querySelector('#other')!)).toBe('fg-secondary')
  })
})

describe('specificity ordering', () => {
  test(':where() adds nothing, so a later rule with fewer classes loses to two classes', () => {
    const { shownColour } = createKitCss(`
.x.y {
  color: var(--cwa-color-fg);
}
:where(.a .b .c) .x {
  color: var(--cwa-color-danger-fg);
}`)
    mount('<div class="a"><div class="b"><div class="c"><p class="x y" data-target>x</p></div></div></div>')

    expect(shownColour(target())).toBe('fg')
  })

  test('a type selector counts, so p.x beats a later .x', () => {
    const { shownColour } = createKitCss(`
p.x {
  color: var(--cwa-color-fg);
}
.x {
  color: var(--cwa-color-danger-fg);
}`)
    mount('<p class="x" data-target>x</p>')

    expect(shownColour(target())).toBe('fg')
  })

  test(':is() and :not() take their most specific argument', () => {
    const { shownColour } = createKitCss(`
.x:not(.z, #none) {
  color: var(--cwa-color-fg);
}
.x.y.w {
  color: var(--cwa-color-danger-fg);
}`)
    mount('<p class="x y w" data-target>x</p>')

    expect(shownColour(target())).toBe('fg')
  })

  test('dots and colons inside an attribute value are not counted', () => {
    const { shownColour } = createKitCss(`
.x.y {
  color: var(--cwa-color-fg);
}
[data-v="a.b:c.d"] {
  color: var(--cwa-color-danger-fg);
}`)
    mount('<p class="x y" data-v="a.b:c.d" data-target>x</p>')

    expect(shownColour(target())).toBe('fg')
  })

  test('an escaped Tailwind class name counts as one class', () => {
    const { shownColour } = createKitCss(`
.cwa\\:aria-expanded\\:text-fg[aria-expanded="true"] {
  color: var(--cwa-color-fg);
}
.a.b.c {
  color: var(--cwa-color-danger-fg);
}`)
    mount('<button class="cwa:aria-expanded:text-fg a b c" aria-expanded="true" data-target>x</button>')

    expect(shownColour(target())).toBe('danger-fg')
  })

  test('a Tailwind group variant matches through :is() and outranks the plain utility', () => {
    const { shownColour } = createKitCss(`
.cwa\\:text-fg-muted {
  color: var(--cwa-color-fg-muted);
}
:is(:where(.cwa\\:group)[data-highlighted] .cwa\\:group-data-highlighted\\:text-fg-secondary) {
  color: var(--cwa-color-fg-secondary);
}`)
    mount('<div class="cwa:group" data-highlighted><span class="cwa:text-fg-muted cwa:group-data-highlighted:text-fg-secondary" data-target>x</span></div>')

    expect(shownColour(target())).toBe('fg-secondary')
  })

  test('an !important declaration beats a more specific normal one', () => {
    const { shownColour } = createKitCss(`
.x {
  color: var(--cwa-color-fg-disabled) !important;
}
#id.x {
  color: var(--cwa-color-fg);
}`)
    mount('<p id="id" class="x" data-target>x</p>')

    expect(shownColour(target())).toBe('fg-disabled')
  })

  test('the later of two equal rules wins', () => {
    const { shownColour } = createKitCss(`
.x {
  color: var(--cwa-color-fg);
}
.y {
  color: var(--cwa-color-accent-fg);
}`)
    mount('<p class="x y" data-target>x</p>')

    expect(shownColour(target())).toBe('accent-fg')
  })
})

describe('what the element shows', () => {
  test('a pseudo-element rule never colours the element itself', () => {
    const { shownColour } = createKitCss(`
.x {
  color: var(--cwa-color-fg);
}
.x::placeholder,
.x:before {
  color: var(--cwa-color-fg-disabled);
}`)
    mount('<input class="x" data-target>')

    expect(shownColour(target())).toBe('fg')
  })

  test('colour is inherited from the nearest ancestor that sets one, through inherit', () => {
    const { shownColour } = createKitCss(`
.panel {
  color: var(--cwa-color-white);
}
.pass {
  color: inherit;
}`)
    mount('<div class="panel"><span class="pass"><b data-target>x</b></span></div>')

    expect(shownColour(target())).toBe('white')
  })

  test('a colour that is not a kit token is not reported as one', () => {
    const { shownColour, shownFill } = createKitCss(`
.x {
  color: var(--cwa-color-fg);
  background-color: var(--cwa-color-surface);
}
.y {
  color: color-mix(in oklab, var(--cwa-color-fg) 50%, transparent);
  background-color: transparent;
}`)
    mount('<p class="x y" data-target>x</p>')

    expect(shownColour(target())).toBeUndefined()
    expect(shownFill(target())).toBeUndefined()
  })

  test('text trimmed to its letters is read from the rule, even with a nested fallback', () => {
    const { trimsToLetters } = createKitCss(`
.cwa\\:trim-text {
  text-box: trim-both cap alphabetic;
  @supports not (text-box: trim-both cap alphabetic) {
    margin-block: calc((1em - 1lh) / 2);
  }
}`)
    mount('<span class="cwa:trim-text" data-target>x</span><span class="other">y</span>')

    expect(trimsToLetters(target())).toBe(true)
    expect(trimsToLetters(document.querySelector('.other')!)).toBe(false)
  })

  test('an open trigger draws its open state and line only while expanded', () => {
    const { drawsOpenState, drawsOpenLine } = createKitCss(`
.cwa\\:aria-expanded\\:shadow-\\[inset_0_-2px_0_currentColor\\][aria-expanded="true"] {
  box-shadow: inset 0 -2px 0 currentColor;
}`)
    mount('<button class="cwa:aria-expanded:shadow-[inset_0_-2px_0_currentColor]" aria-expanded="true" data-target>x</button>')

    expect(drawsOpenState(target())).toBe(true)
    expect(drawsOpenLine(target())).toBe(true)
    target().setAttribute('aria-expanded', 'false')
    expect(drawsOpenState(target())).toBe(false)
    expect(drawsOpenLine(target())).toBe(false)
  })
})

describe('selectors the DOM cannot match', () => {
  test('a selector whose matches() throws fails loudly, naming it, instead of reading as no match', () => {
    const { shownColour } = createKitCss(`
.x >>> .y {
  color: var(--cwa-color-danger-fg);
}`)
    mount('<p class="x" data-target>x</p>')

    expect(() => shownColour(target())).toThrow('The kit CSS resolver cannot match ".x >>> .y"')
  })
})
