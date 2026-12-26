import { expectTypeOf } from 'vitest'
import { ref } from 'vue'
import type { Component } from 'vue'
import type { useCwaFieldSaver } from '../../src/runtime/composables/cwa-field-saver'
import type { useCwaResourceModel } from '../../src/runtime/composables/cwa-resource-model'
import type { CwaResource } from '../../src/runtime/resources/resource-utils'
import { CwaManagerPanelArea, createCwaEditHolds, createCwaFieldSaverDouble, createCwaResourceModelDouble, createCwaServices } from '../../src/runtime/test-utils'
import type { CwaBusyReason, CwaFieldSaverCall } from '../../src/runtime/test-utils'

const flush = () => Promise.resolve(false as const)

export function theSaverDoubleIsTheRealSaver() {
  const saver = createCwaFieldSaverDouble(() => '/component/html_contents/1', { flush, label: 'Body' })
  expectTypeOf(saver).toExtend<ReturnType<typeof useCwaFieldSaver>>()
  expectTypeOf<ReturnType<typeof useCwaFieldSaver>>().not.toHaveProperty('busy')
  expectTypeOf(saver).not.toHaveProperty('busy')
  expectTypeOf(saver.options.flush).toEqualTypeOf<() => Promise<CwaResource | false>>()
  expectTypeOf(saver.calls).not.toBeAny()
}

export function theSaverCallsAreTheRealArguments() {
  const call = {} as CwaFieldSaverCall
  if (call[0] === 'saved') {
    expectTypeOf(call[1]).toEqualTypeOf<CwaResource | undefined>()
  }
  if (call[0] === 'failed') {
    expectTypeOf(call[1]).toEqualTypeOf<string>()
  }
  // @ts-expect-error
  const unknown: CwaFieldSaverCall = ['flushed']
  // @ts-expect-error
  const wrong: CwaFieldSaverCall = ['failed', 404]
  return [unknown, wrong]
}

export function theModelDoubleIsTheRealModel() {
  const model = createCwaResourceModelDouble<string>(ref('/component/html_contents/1'), 'html', { value: '<p>Hello</p>' })
  expectTypeOf(model).toExtend<ReturnType<typeof useCwaResourceModel<string>>>()
  expectTypeOf(model.model.value).toEqualTypeOf<string | null | undefined>()
  expectTypeOf(model.busy.value).toEqualTypeOf<CwaBusyReason | false>()
  expectTypeOf(model.writes).toEqualTypeOf<(string | null | undefined)[]>()
  // @ts-expect-error
  model.store(1)
}

export function theEditHoldsTakeOnlyTheRealReasons() {
  const holds = createCwaEditHolds()
  expectTypeOf(holds.hold('/component/html_contents/1', 'publishing')).toEqualTypeOf<() => void>()
  // @ts-expect-error
  holds.hold('/component/html_contents/1', 'saving')
  // @ts-expect-error
  createCwaEditHolds(iri => iri)
}

export function theAreaAndServicesNeedNoArguments() {
  expectTypeOf(CwaManagerPanelArea).toEqualTypeOf<Component>()
  expectTypeOf(createCwaServices).parameters.toEqualTypeOf<[]>()
  expectTypeOf(createCwaServices().get).toBeFunction()
}
