export default defineNuxtConfig({
  extends: ['../../../src/layer'],
  compatibilityDate: '2026-01-01',
  routeRules: process.env.E2E_LOGIN_RULE_OFF ? { '/sign-in': { appMiddleware: { 'cwa-login': false } } } : {},
  telemetry: false,
  cwa: {
    auth: { loginPath: '/sign-in' },
  },
})
