export default defineNuxtConfig({
  extends: ['../../../src/layer'],
  compatibilityDate: '2026-01-01',
  telemetry: false,
  skewProtection: { enabled: false },
  aiReady: { enabled: false },
  cwa: {
    auth: { loginPath: '/sign-in' },
  },
})
