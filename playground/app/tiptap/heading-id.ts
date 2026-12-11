import { Extension } from '@tiptap/core'

const HEADING_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

export const HeadingId = Extension.create({
  name: 'headingId',
  addGlobalAttributes() {
    return [{
      types: ['heading'],
      attributes: {
        id: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const id = element.getAttribute('id')
            return id && HEADING_ID.test(id) ? id : null
          },
          renderHTML: (attributes: { id?: string | null }) => (attributes.id ? { id: attributes.id } : {}),
        },
      },
    }]
  },
})
