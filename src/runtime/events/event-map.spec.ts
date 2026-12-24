import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { CWA_EVENTS } from './event-map'

const runtime = resolve(__dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      return sources(path)
    }
    return /\.(ts|vue)$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name) && path !== join(runtime, 'events', 'event-map.ts') ? [path] : []
  })
}

describe('CWA_EVENTS', () => {
  test('lists only names the module fires, so a listener never waits for an event that never comes', () => {
    const code = sources(runtime).map(path => readFileSync(path, 'utf8')).join('\n')
    const fired = (name: string) => new RegExp(`\\.(tell|ask|announce)\\(\\s*'${name}'`).test(code)
    expect(Object.keys(CWA_EVENTS).filter(name => !fired(name))).toEqual([])
  })
})
