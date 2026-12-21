// The comments the editor finds a group's and a position's elements by, as nodes because a production build drops comments written in a template.
import { createCommentVNode } from 'vue'

export const elementsStart = createCommentVNode('cwa-start')

export const elementsEnd = createCommentVNode('cwa-end')
