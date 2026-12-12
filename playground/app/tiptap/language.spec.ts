// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { Editor } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { Language } from './language'

let editor: Editor | undefined

function editorFor(content: string) {
  editor = new Editor({ element: document.createElement('div'), content, extensions: [StarterKit, Language] })
  return editor
}

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

describe('the reference editor\'s Language mark keeps a passage\'s language for screen readers (#728, WCAG 3.1.2)', () => {
  test('a passage marked with its language and direction round-trips unchanged', () => {
    expect(editorFor('<p><span lang="fr-CA" dir="rtl">bonjour</span></p>').getHTML()).toBe('<p><span lang="fr-CA" dir="rtl">bonjour</span></p>')
  })

  test('a language alone, or a direction alone, is kept', () => {
    expect(editorFor('<p>Say <span lang="de">hallo</span> and <span dir="auto">مرحبا</span></p>').getHTML()).toBe('<p>Say <span lang="de">hallo</span> and <span dir="auto">مرحبا</span></p>')
  })

  test('a language the API would refuse is dropped and its text kept', () => {
    expect(editorFor('<p>Say <span lang="en_GB">hello</span> there</p>').getHTML()).toBe('<p>Say hello there</p>')
  })

  test('an invalid language beside a valid direction keeps only the direction', () => {
    expect(editorFor('<p><span lang="en GB" dir="RTL">hello</span></p>').getHTML()).toBe('<p><span dir="RTL">hello</span></p>')
  })

  test('a direction the API would refuse is dropped', () => {
    expect(editorFor('<p><span lang="fr" dir="sideways">bonjour</span></p>').getHTML()).toBe('<p><span lang="fr">bonjour</span></p>')
  })

  test('setting the language on a selection wraps only that text, and unsetting it removes it', () => {
    const edited = editorFor('<p>Hello bonjour there</p>')
    edited.chain().setTextSelection({ from: 7, to: 14 }).setLanguage({ lang: 'fr', dir: 'ltr' }).run()
    expect(edited.getHTML()).toBe('<p>Hello <span lang="fr" dir="ltr">bonjour</span> there</p>')

    edited.chain().setTextSelection({ from: 7, to: 14 }).unsetLanguage().run()
    expect(edited.getHTML()).toBe('<p>Hello bonjour there</p>')
  })
})
