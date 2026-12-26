import { expectTypeOf } from 'vitest'
import { useCwaRealtime } from '../../src/runtime/composables/cwa-realtime'
import type { RealtimePeer } from '../../src/runtime/composables/cwa-realtime'

export function aPeerSaysWhichVersionItIsInWhenItSentOne() {
  const { peers } = useCwaRealtime('/component/html_contents/1')
  expectTypeOf(peers.value).toEqualTypeOf<RealtimePeer[]>()
  expectTypeOf(peers.value[0]!.version).toEqualTypeOf<'draft' | 'published' | undefined>()
}

export function theVersionIsOnlyDraftOrPublished() {
  // @ts-expect-error
  const peer: RealtimePeer = { clientId: 'c', user: { id: '/users/1' }, name: 'A', state: 'selected', expiresAt: 0, colour: '#000', isSelf: false, idle: false, version: 'live' }
  return peer
}
