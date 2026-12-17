// Counts the items a slot renders, skipping comments and blank text and looking inside fragments.
import { Comment, Fragment, Text } from 'vue'
import type { VNode } from 'vue'

export function countItems(nodes: unknown[] | undefined): number {
  return (nodes ?? []).reduce<number>((count, node) => {
    if (!node || typeof node !== 'object') return count
    const vnode = node as VNode
    if (vnode.type === Comment) return count
    if (vnode.type === Text && !String(vnode.children ?? '').trim()) return count
    if (vnode.type === Fragment) return count + countItems(vnode.children as unknown[])
    return count + 1
  }, 0)
}
