// Defines a CWA page's default og image through nuxt-og-image.
import type { MaybeRefOrGetter } from 'vue'
import { defineOgImage } from '#imports'

export interface CwaPageOgImage {
  title: MaybeRefOrGetter<string | undefined>
  description: MaybeRefOrGetter<string | undefined>
  siteName: MaybeRefOrGetter<string | undefined>
}

export function useCwaPageOgImage(page: CwaPageOgImage): void {
  defineOgImage('CwaDefault', page, { height: 630 })
}
