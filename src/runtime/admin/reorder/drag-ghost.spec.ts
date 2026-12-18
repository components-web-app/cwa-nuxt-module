// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createDragGhost } from './drag-ghost'

let container: HTMLElement

function placed(element: HTMLElement, left: number, top: number, width: number, height: number) {
  element.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect
  return element
}

function page(html: string) {
  container.innerHTML = html
  return placed(container.querySelector<HTMLElement>('#component')!, 100, 50, 900, 300)
}

const ghostOf = (element: HTMLElement, x = 300, y = 80) => {
  const ghost = createDragGhost([element], container, x, y)
  const shown = container.querySelector<HTMLElement>('[data-cwa-drag-ghost]')!
  return { ghost, shown, copy: shown.querySelector<HTMLElement>('.component')! }
}

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the ghost of something dragged', () => {
  test('has its whole size, starts exactly over it and keeps the point picked up under the pointer', () => {
    const { ghost, shown, copy } = ghostOf(page('<div id="component" class="component">Text</div>'))
    expect([shown.style.width, shown.style.height]).toEqual(['900px', '300px'])
    expect(shown.dataset.cwaDragGhost).toBe('')
    expect([copy.style.width, copy.style.height, copy.style.left, copy.style.top]).toEqual(['900px', '300px', '0px', '0px'])
    ghost.moveTo(300, 80)
    expect(shown.style.translate).toBe('100px 50px')
    ghost.moveTo(320, 400)
    expect(shown.style.translate).toBe('120px 370px')
    ghost.remove()
    expect(shown.isConnected).toBe(false)
  })

  test('picked up by a handle below a small link, the pointer is on the link\'s edge, so the link is over the place it would go, and it is marked small, to be drawn almost solid', () => {
    const link = page('<a id="component" class="component">Link</a>')
    placed(link, 100, 50, 60, 24)
    const { ghost, shown } = ghostOf(link, 130, 96)
    expect(shown.dataset.cwaDragGhost).toBe('small')
    ghost.moveTo(130, 96)
    expect(shown.style.translate).toBe('100px 72px')
  })

  test('shows every root of a component where it was, leaving out one that shows nothing', () => {
    container.innerHTML = '<h2>Title</h2><p>Text</p><i>Hidden</i>'
    const [title, text, hidden] = [...container.children] as [HTMLElement, HTMLElement, HTMLElement]
    createDragGhost([placed(title, 10, 20, 200, 40), placed(text, 10, 80, 300, 60), placed(hidden, 0, 0, 0, 0)], container, 10, 20)
    const shown = container.querySelector<HTMLElement>('[data-cwa-drag-ghost]')!
    expect([shown.style.width, shown.style.height]).toEqual(['300px', '120px'])
    expect(shown.querySelector<HTMLElement>('p')!.style.top).toBe('60px')
    expect(shown.textContent).toBe('TitleText')
  })

  test('is out of the focus order and the accessibility tree, and repeats no id, shared name, handler or admin attribute', () => {
    const { shown, copy } = ghostOf(page('<form id="outer" data-cwa-page-area><div id="component" class="component" data-cwa-reorder-held><label for="field">Name</label><input id="field" name="choice" type="radio" autofocus accesskey="s"><svg onload="run()"></svg></div></form>'))
    expect(shown.inert).toBe(true)
    expect(shown.getAttribute('aria-hidden')).toBe('true')
    expect(copy.textContent).toBe('Name')
    const names = [...shown.querySelectorAll('*')].flatMap(each => each.getAttributeNames())
    expect(names).toContain('type')
    expect(names.filter(name => /^(?:id|name|for|form|autofocus|accesskey|on.*|data-cwa-.*)$/.test(name))).toEqual([])
  })

  test('shows what was typed and chosen', () => {
    const element = page('<div id="component" class="component"><input><select><option>One</option><option>Two</option></select></div>')
    element.querySelector('input')!.value = 'typed'
    element.querySelector('select')!.selectedIndex = 1
    const { copy } = ghostOf(element)
    expect(copy.querySelector('input')!.value).toBe('typed')
    expect(copy.querySelector('select')!.selectedIndex).toBe(1)
  })

  test('holds no script, style or anything that loads: an image, video, iframe or canvas is a still of its size', () => {
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as any)
    const element = page('<div id="component" class="component"><script>run()</script><style>p{}</style><link rel="stylesheet"><picture><source srcset="a.webp"><img alt=""></picture><video></video><iframe></iframe><object></object><embed><audio></audio><canvas width="20" height="10"></canvas></div>')
    const image = placed(element.querySelector('img')!, 0, 0, 200, 100)
    Object.defineProperties(image, { naturalWidth: { value: 4000 }, naturalHeight: { value: 2000 } })
    const { copy } = ghostOf(element)
    expect(copy.querySelector('script, style, link, source, img, video, iframe, object, embed, audio')).toBeNull()
    const stills = [...copy.querySelectorAll('canvas')]
    expect(stills).toHaveLength(7)
    expect([stills[0]!.width, stills[0]!.height]).toEqual([200 * devicePixelRatio, 100 * devicePixelRatio])
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 200 * devicePixelRatio, 100 * devicePixelRatio)
  })

  test('an image that cannot be drawn, such as a broken one, leaves an empty box and never stops the drag', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {
      throw new Error('broken')
    } } as any)
    const element = page('<div id="component" class="component"><img alt="">After</div>')
    Object.defineProperties(element.querySelector('img')!, { naturalWidth: { value: 10 }, naturalHeight: { value: 10 } })
    expect(ghostOf(element).copy.textContent).toBe('After')
  })

  test('never starts a second copy of a custom element, in the component or around it', () => {
    const connected = vi.fn()
    customElements.define('x-player', class extends HTMLElement {
      connectedCallback() {
        connected()
      }
    })
    const element = page('<x-player class="around"><div id="component" class="component"><x-player>Song</x-player></div></x-player>')
    connected.mockClear()
    const { shown, copy } = ghostOf(element)
    expect(connected).not.toHaveBeenCalled()
    expect(copy.textContent).toBe('Song')
    expect(shown.querySelector('.around')!.contains(copy)).toBe(true)
  })

  test('keeps the classes around it, so styles that depend on where it sits still apply, without their boxes', () => {
    const { shown } = ghostOf(page('<nav class="menu"><ul class="items" style="color: red"><li id="component" class="component">Home</li></ul></nav>'))
    expect(shown.querySelector('nav.menu > ul.items > li.component')).not.toBeNull()
    expect(shown.querySelector<HTMLElement>('.items')!.style).toMatchObject({ color: 'red', display: 'contents' })
  })

  test('has the colour behind the component, so light text from a dark section stays readable over a light one', () => {
    expect(ghostOf(page('<section style="background-color: rgb(1, 2, 3)"><div><p id="component" class="component">Light</p></div></section>')).shown.style.backgroundColor).toBe('rgb(1, 2, 3)')
  })

  test('shows a scrolled part, such as a carousel, where it was scrolled to', () => {
    const element = page('<div id="component" class="component"><div class="track"></div></div>')
    element.querySelector('.track')!.scrollLeft = 240
    expect(ghostOf(element).copy.querySelector('.track')!.scrollLeft).toBe(240)
  })

  test('a row laid out by its table\'s columns keeps their widths, less its own padding, once the copy is away from the table', () => {
    const row = page('<div id="component" class="component">Text</div>')
    const styles = getComputedStyle
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const style = styles(element)
      const values: Record<string, string> = element === row
        ? { gridTemplateColumns: 'subgrid [] [] []', paddingLeft: '16px', paddingRight: '44px' }
        : element === row.parentElement ? { gridTemplateColumns: '600px 300px', columnGap: '24px' } : {}
      return new Proxy(style, { get: (target, key) => typeof key === 'string' && key in values ? values[key] : Reflect.get(target, key, target) })
    })
    const { copy } = ghostOf(row)
    expect(copy.style.gridTemplateColumns).toBe('584px 256px')
    expect(copy.style.columnGap).toBe('24px')
  })
})
