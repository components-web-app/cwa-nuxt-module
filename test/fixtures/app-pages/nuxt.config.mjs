import { fileURLToPath } from 'node:url'

const rule = process.env.E2E_APP_LAYOUT_RULE

export default defineNuxtConfig({
  extends: ['../../../src/layer'],
  modules: [
    (_options, nuxt) => {
      nuxt.hook('pages:extend', (pages) => {
        pages.push({ name: 'from-module', path: '/from-module', file: fileURLToPath(new URL('./module-page.vue', import.meta.url)) })
      })
    },
  ],
  routeRules: rule ? { '/**': { appLayout: rule } } : {},
  compatibilityDate: '2026-01-01',
  telemetry: false,
})
