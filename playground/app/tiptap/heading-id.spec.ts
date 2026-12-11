// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { Editor } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { HeadingId } from './heading-id'

let editor: Editor | undefined

function edited(content: string) {
  editor = new Editor({ element: document.createElement('div'), content, extensions: [StarterKit, HeadingId] })
  return editor.getHTML()
}

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

describe('editing rich text keeps the heading ids a page links to', () => {
  test('a heading keeps its id, so a #pricing link still reaches it after a save', () => {
    expect(edited('<h2 id="pricing">Pricing</h2><h3 id="faq_2">FAQ</h3><p>Text</p>')).toBe('<h2 id="pricing">Pricing</h2><h3 id="faq_2">FAQ</h3><p>Text</p>')
  })

  test('an id the API would refuse, or one on anything but a heading, is dropped', () => {
    expect(edited(`<h2 id="2nd">a</h2><h2 id="has space">b</h2><h2 id="${'a'.repeat(65)}">c</h2><p id="intro">d</p>`)).toBe('<h2>a</h2><h2>b</h2><h2>c</h2><p>d</p>')
  })

  test('a heading without an id gets none', () => {
    expect(edited('<h2>Plain</h2>')).toBe('<h2>Plain</h2>')
  })
})
