import { expectTypeOf } from 'vitest'
import { ref } from 'vue'
import { useCwaAdminItem } from '../../src/layer/_composables/useCwaAdminItem'
import type { CwaAdminItemAction } from '../../src/layer/_composables/useCwaAdminItem'

const emit = (() => undefined) as unknown as ((evt: 'close') => void) & ((evt: 'reload') => void)

export function anExtensionDialogPassesOnlyThePublicOptions() {
  const item = useCwaAdminItem({ createEndpoint: '/fixture/orders', emit, resourceType: 'Order', defaultResource: () => ({}), endpoint: ref('/fixture/orders/1') })
  expectTypeOf(item.runAction).toEqualTypeOf<(action: CwaAdminItemAction) => Promise<boolean>>()
  expectTypeOf(item.actionRunning.value).toEqualTypeOf<boolean>()
  expectTypeOf(item.loadResource).toBeFunction()
  expectTypeOf(item.localResourceData).not.toBeAny()
}

export function theInternalItemPageOptionsAreNotPublic() {
  // @ts-expect-error
  useCwaAdminItem({ createEndpoint: '/fixture/orders', emit, defaultResource: {}, openCreated: false })
  // @ts-expect-error
  useCwaAdminItem({ createEndpoint: '/fixture/orders', emit, defaultResource: {}, routeHashAfterAdd: '#routes' })
}

export function createEndpointAndEmitAreRequired() {
  // @ts-expect-error
  useCwaAdminItem({ emit, defaultResource: {} })
  // @ts-expect-error
  useCwaAdminItem({ createEndpoint: '/fixture/orders', defaultResource: {} })
}
