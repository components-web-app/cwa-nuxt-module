import { expectTypeOf } from 'vitest'
import type { UnwrapNestedRefs } from 'vue'
import { useCwaComponent } from '../../src/runtime/composables/public/cwa-component'
import { withFile } from '../../src/runtime/composables/public/cwa-file-plugin'
import { withCollection } from '../../src/runtime/composables/public/cwa-collection-plugin'
import type { CwaFileReturnType } from '../../src/runtime/composables/public/cwa-file-types'
import type { CwaResource } from '../../src/runtime/resources/resource-utils'

interface HeroData {
  title: string
  subtitle?: string | null
}

const props = { iri: '/component/hero' }

export function untypedCallKeepsAnyDataAndInfersPlugins() {
  const { resource, files, collectionItems } = useCwaComponent(props, [withFile(), withCollection()])
  expectTypeOf(resource.value?.data).toEqualTypeOf<CwaResource | undefined>()
  expectTypeOf(resource.value!.data!.anything).toBeAny()
  expectTypeOf(files).toEqualTypeOf<Record<string, UnwrapNestedRefs<CwaFileReturnType>>>()
  expectTypeOf(collectionItems.value).toEqualTypeOf<CwaResource[] | undefined>()
}

export function typedCallGivesTheComponentsFieldsAndTheCwaFields() {
  const { resource } = useCwaComponent<HeroData>(props)
  const data = resource.value?.data
  expectTypeOf(data?.title).toEqualTypeOf<string | undefined>()
  expectTypeOf(data?.subtitle).toEqualTypeOf<string | null | undefined>()
  expectTypeOf(data?.['@id']).toEqualTypeOf<string | undefined>()
  expectTypeOf(data?._metadata.persisted).toEqualTypeOf<boolean | undefined>()
  expectTypeOf(resource.value?.apiState).not.toBeAny()
}

export function typedCallWithNamedPluginsKeepsFiles() {
  const { resource, files } = useCwaComponent<HeroData, [ReturnType<typeof withFile>]>(props, [withFile()])
  expectTypeOf(resource.value?.data?.title).toEqualTypeOf<string | undefined>()
  expectTypeOf(files).toEqualTypeOf<Record<string, UnwrapNestedRefs<CwaFileReturnType>>>()
}

export function typedCallRefusesAFieldTheTypeLacks() {
  const { resource } = useCwaComponent<HeroData>(props)
  // @ts-expect-error not a field of HeroData
  return resource.value?.data?.heading
}

export function typedCallWithoutPluginsHasNoFiles() {
  const result = useCwaComponent<HeroData>(props)
  // @ts-expect-error no withFile
  return result.files
}
