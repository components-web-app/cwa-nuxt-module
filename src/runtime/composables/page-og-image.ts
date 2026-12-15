import type { MaybeRefOrGetter } from 'vue'
import { defineOgImage } from '#imports'

export interface CwaPageOgImage {
  title: MaybeRefOrGetter<string | null | undefined>
  description: MaybeRefOrGetter<string | null | undefined>
  siteName: MaybeRefOrGetter<string | null | undefined>
}

export function useCwaPageOgImage(page: CwaPageOgImage): void {
  defineOgImage('CwaDefault', page, { height: 630 })
}
