export default defineNuxtConfig({
  extends: ['../../../src/layer'],
  routeRules: process.env.E2E_LOGIN_RULE_OFF ? { '/sign-in': { appMiddleware: { 'cwa-login': false }, headers: { 'x-frame-options': 'DENY' } } } : {},
  compatibilityDate: '2026-01-01',
  telemetry: false,
  cwa: {
    auth: { loginPath: '/sign-in' },
  },
})
