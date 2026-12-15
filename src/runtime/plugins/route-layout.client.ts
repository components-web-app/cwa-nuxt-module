// Holds a navigation until the layout named by its route rules has loaded.
import type { Component } from 'vue'
import type { Router } from 'vue-router'
import type { ObjectPlugin } from '#app/nuxt'
import { defineNuxtPlugin, getRouteRules } from '#imports'
// @ts-ignore
import layouts from '#build/layouts'

type AsyncLayout = Component & { __asyncLoader?: () => Promise<unknown>, __asyncResolved?: unknown }

export default defineNuxtPlugin({
  name: 'cwa-route-layout-plugin',
  setup(nuxtApp) {
    const router = nuxtApp.$router as Router
    nuxtApp.hook('app:mounted', () => {
      router.beforeEach(async (to) => {
        if (to.meta.layout !== undefined) {
          return
        }
        const name = getRouteRules({ path: to.path }).appLayout
        const layout = typeof name === 'string' ? (layouts as Record<string, AsyncLayout>)[name] : undefined
        if (layout?.__asyncLoader && !layout.__asyncResolved) {
          await layout.__asyncLoader().catch(() => undefined)
        }
      })
    })
  },
} as ObjectPlugin)
