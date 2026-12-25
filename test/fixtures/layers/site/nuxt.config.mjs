import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  extends: ['@fixture/theme', '../base', '../../../../src/layer'],
  css: ['#build/cwa-theme.css'],
  compatibilityDate: '2026-01-01',
  telemetry: false,
  hooks: {
    'cwa:build:extend': register => register({ name: 'fixture-extra', prefix: 'Extra', label: 'Extra', dir: fileURLToPath(new URL('../extension', import.meta.url)) }),
  },
})
