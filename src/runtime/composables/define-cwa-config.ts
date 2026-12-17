// defineCwaConfig: the macro a CWA template declares its config with, read at build time and empty at runtime.
import type { CwaComponentConfig } from '#cwa/types'

export const defineCwaConfig = /* @__NO_SIDE_EFFECTS__ */ (_config: CwaComponentConfig): void => {}
