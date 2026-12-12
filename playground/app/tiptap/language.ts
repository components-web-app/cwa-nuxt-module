import { Mark, mergeAttributes } from '@tiptap/core'

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/
const DIR = /^(?:ltr|rtl|auto)$/i

export interface LanguageAttributes {
  lang?: string | null
  dir?: string | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    language: {
      setLanguage: (attributes: LanguageAttributes) => ReturnType
      unsetLanguage: () => ReturnType
    }
  }
}

function validLang(element: HTMLElement) {
  const lang = element.getAttribute('lang')
  return lang && LANG.test(lang) ? lang : null
}

function validDir(element: HTMLElement) {
  const dir = element.getAttribute('dir')
  return dir && DIR.test(dir) ? dir : null
}

export const Language = Mark.create({
  name: 'language',

  addAttributes() {
    return {
      lang: {
        default: null,
        parseHTML: validLang,
        renderHTML: (attributes: LanguageAttributes) => (attributes.lang ? { lang: attributes.lang } : {}),
      },
      dir: {
        default: null,
        parseHTML: validDir,
        renderHTML: (attributes: LanguageAttributes) => (attributes.dir ? { dir: attributes.dir } : {}),
      },
    }
  },

  parseHTML() {
    return [{
      tag: 'span',
      getAttrs: (element: HTMLElement) => (validLang(element) || validDir(element) ? null : false),
    }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0]
  },

  addCommands() {
    return {
      setLanguage: attributes => ({ commands }) => commands.setMark(this.name, attributes),
      unsetLanguage: () => ({ commands }) => commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    }
  },
})
