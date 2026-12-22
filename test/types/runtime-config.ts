import { expectTypeOf } from 'vitest'
import type { RuntimeConfig } from 'nuxt/schema'
import type { CwaRuntimeConfig } from '../../src/module'

declare module '../../src/module' {
  interface CwaRuntimeConfig {
    redisUrl: string
  }
}

export function aPackageAddsItsOwnPrivateKeysToCwaRuntimeConfig(config: RuntimeConfig) {
  expectTypeOf(config.cwa).toEqualTypeOf<CwaRuntimeConfig>()
  expectTypeOf(config.cwa.redisUrl).toEqualTypeOf<string>()
  expectTypeOf(config.cwa.apiUrl).toEqualTypeOf<string>()
}
