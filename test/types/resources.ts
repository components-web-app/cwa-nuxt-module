import { expectTypeOf } from 'vitest'
import type { Resources } from '../../src/runtime/resources/resources'
import type { CwaResourceTypes } from '../../src/runtime/resources/resource-utils'

export function aResourceTypeIsTheSharedEnum(resources: Resources) {
  expectTypeOf(resources.getResourceTypeFromIri('/page_data/1')).toEqualTypeOf<CwaResourceTypes | undefined>()
}
