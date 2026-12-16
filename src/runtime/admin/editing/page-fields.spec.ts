import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, ref } from 'vue'
import { pageFieldAt, pageFieldTarget } from './page-fields'
import { registerInstance } from './manageable-instances'
import type Cwa from '#cwa/cwa'
import { CwaServices } from '#cwa/cwa-services'

function buildCwa({ canPublish = true, displayPageIri = '/_/pages/shown' }: { canPublish?: boolean, displayPageIri?: string } = {}) {
  return {
    services: new CwaServices(),
    auth: { canPublish: computed(() => canPublish) },
    resources: {
      displayPageIri: computed(() => displayPageIri),
      findAllPublishableIris: vi.fn((iri: string) => [iri]),
    },
  } as unknown as Cwa
}

function render(html: string) {
  document.body.innerHTML = html
  return (selector: string) => document.querySelector<HTMLElement>(selector)!
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('pageFieldTarget', () => {
  test('names the page of the closest data-cwa-page and the marked tab and field', () => {
    const $ = render('<div data-cwa-page="/_/pages/parent"><h1 id="title" data-cwa-page-field="title" data-cwa-page-tab="seo">Title</h1></div>')

    expect(pageFieldTarget(buildCwa(), $('#title'))).toEqual({ iri: '/_/pages/parent', tab: 'seo', field: 'title' })
  })

  test('falls back to the page on screen', () => {
    const $ = render('<h1 id="title" data-cwa-page-field="title">Title</h1>')

    expect(pageFieldTarget(buildCwa(), $('#title'))).toEqual({ iri: '/_/pages/shown', field: 'title' })
  })

  test('is nothing for someone who cannot publish', () => {
    const $ = render('<h1 id="title" data-cwa-page-field="title">Title</h1>')

    expect(pageFieldTarget(buildCwa({ canPublish: false }), $('#title'))).toBeUndefined()
  })

  test('is nothing with no page to name', () => {
    const $ = render('<h1 id="title" data-cwa-page-field="title">Title</h1>')

    expect(pageFieldTarget(buildCwa({ displayPageIri: '' }), $('#title'))).toBeUndefined()
  })
})

describe('pageFieldAt', () => {
  test('finds the marked element around the node', () => {
    const $ = render('<h1 id="title" data-cwa-page-tab="seo"><span id="word">Title</span></h1>')

    expect(pageFieldAt(buildCwa(), $('#word'))).toBe($('#title'))
  })

  test('is nothing outside a marked element, or for a node that is not an element', () => {
    const $ = render('<p id="plain">Text</p>')

    expect(pageFieldAt(buildCwa(), $('#plain'))).toBeUndefined()
    expect(pageFieldAt(buildCwa(), null)).toBeUndefined()
    expect(pageFieldAt(buildCwa(), window)).toBeUndefined()
  })

  test('is nothing for a marked element that names no page', () => {
    const $ = render('<h1 id="title" data-cwa-page-field="title">Title</h1>')

    expect(pageFieldAt(buildCwa({ canPublish: false }), $('#title'))).toBeUndefined()
  })

  test('a component inside the marked element and around the node wins', () => {
    const $ = render('<section id="hero" data-cwa-page-field="title"><div id="component"><span id="word">Word</span></div><span id="outside">Out</span></section>')
    const $cwa = buildCwa()
    registerInstance($cwa, '/component/inner', ref([$('#component')]))

    expect(pageFieldAt($cwa, $('#word'))).toBeUndefined()
    expect(pageFieldAt($cwa, $('#outside'))).toBe($('#hero'))
  })

  test('a component the marked element sits in, or one that is the marked element, never wins', () => {
    const $ = render('<div id="outer"><h1 id="title" data-cwa-page-field="title"><span id="word">Title</span></h1></div>')
    const $cwa = buildCwa()
    registerInstance($cwa, '/component/outer', ref([$('#outer')]))
    registerInstance($cwa, '/component/root', ref([$('#title')]))

    expect(pageFieldAt($cwa, $('#word'))).toBe($('#title'))
  })
})
