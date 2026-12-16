// Keys a declared page data field's options by their JSON, so kit choices can hold any value.
import { computed } from 'vue'
import isEqual from 'lodash-es/isEqual'
import type { CwaPageDataFieldMeta } from '#cwa/types'
import type { ResourceModelField } from '#cwa/resources/model-editors'

type Options = NonNullable<CwaPageDataFieldMeta['options']>

function isNone(value: unknown) {
  return value === null || value === undefined
}

export function declaredFieldOptions(field: ResourceModelField<any>, declared: Options, multiple: boolean) {
  function keyOf(value: unknown) {
    const option = declared.find(candidate => isEqual(candidate.value, value))
    return JSON.stringify(option ? option.value : value)
  }

  function toKeys(value: unknown) {
    if (isNone(value)) {
      return value as null | undefined
    }
    return multiple && Array.isArray(value) ? value.map(keyOf) : keyOf(value)
  }

  function toValue(keys: string | string[] | null | undefined) {
    if (isNone(keys)) {
      return null
    }
    return Array.isArray(keys) ? keys.map(key => JSON.parse(key)) : JSON.parse(keys!)
  }

  const options = computed(() => {
    const stored = [field.model.value].flat().filter(value => !isNone(value) && !declared.some(option => isEqual(option.value, value)))
    return [
      ...declared.map(option => ({ ...option, value: isNone(option.value) ? null : JSON.stringify(option.value) })),
      ...stored.map(value => ({ label: typeof value === 'string' ? value : JSON.stringify(value), value: JSON.stringify(value) })),
    ]
  })

  const model = {
    ...field,
    model: computed({
      get: () => toKeys(field.model.value),
      set: (keys) => {
        field.model.value = toValue(keys as string | string[] | null | undefined)
      },
    }),
    remoteChange: computed(() => field.remoteChange.value && { ...field.remoteChange.value, value: toKeys(field.remoteChange.value.value) }),
  }

  return { options, model }
}
