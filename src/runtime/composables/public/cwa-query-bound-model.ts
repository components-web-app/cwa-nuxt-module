// useCwaQueryBoundModel: a model kept in step with one or more URL query parameters.
import { useRouter, useRoute } from 'vue-router'
import type { LocationQueryValue } from 'vue-router'
import { computed, ref, toRaw, watch } from 'vue'
import debounce from 'lodash-es/debounce'

type ModelOps = {
  defaultValue?: any
  delay?: number
  asNumber?: boolean
}

export const useCwaQueryBoundModel = (queryParam: string | string[], ops?: ModelOps) => {
  const route = useRoute()
  const router = useRouter()
  let debounced: any

  const exp = new RegExp(`^${queryParam}\\[([a-zA-Z0-9]+)]$`, 'i')
  const matchingQueryParams = computed(() => {
    if (!route) {
      return []
    }
    if (Array.isArray(queryParam)) {
      const foundParams: string[] = []
      for (const p of queryParam) {
        route.query[p] && foundParams.push(p)
      }
      return foundParams
    }
    if (route.query[queryParam]) {
      return [queryParam]
    }
    const allQueryParams = Object.keys(route.query)
    return allQueryParams.filter(param => exp.test(param))
  })

  const matchedQueryParamValue = computed(() => {
    const matchingParams = matchingQueryParams.value
    if (!matchingParams || !matchingParams.length || !route) {
      return null
    }
    const matchedParam = matchingParams[0] as typeof matchingQueryParams.value[0]
    const normalizeValueAsArray = (valueIsArray: boolean, value: LocationQueryValue | LocationQueryValue[]) => {
      if (Array.isArray(value)) {
        return value
      }
      if (valueIsArray) {
        return [value]
      }
      return (ops?.asNumber && value !== null) ? Number(value) : value
    }

    if (Array.isArray(queryParam)) {
      for (const p of queryParam) {
        const valueIsArray = p.endsWith('[]')
        if (route.query[p]) {
          return normalizeValueAsArray(valueIsArray, route.query[p])
        }
      }
    }
    else if (route.query[queryParam]) {
      const valueIsArray = queryParam.endsWith('[]')
      return normalizeValueAsArray(valueIsArray, route.query[queryParam])
    }

    const matches = matchedParam.match(exp)
    if (!matches || matches.length < 2) {
      return null
    }
    const matchingObjectKey = matches[1]
    if (matchingParams.length && matchingObjectKey) {
      return { [matchingObjectKey]: route.query[matchedParam] }
    }
    return null
  })

  const model = ref(matchedQueryParamValue.value !== null ? matchedQueryParamValue.value : ops?.defaultValue)

  let skipNextQueryWrite = false

  watch(matchedQueryParamValue, (newValue) => {
    // if the query param value(s) changes, update the model
    if (newValue === null && ops?.defaultValue !== undefined) {
      if (toRaw(model.value) !== toRaw(ops.defaultValue)) {
        skipNextQueryWrite = true
        model.value = ops.defaultValue
      }
      return
    }
    model.value = newValue
  })

  watch(model, async (newValue) => {
    // update the query params on model change
    if (debounced) {
      debounced.cancel()
    }

    if (skipNextQueryWrite) {
      skipNextQueryWrite = false
      return
    }

    if (!route) {
      return
    }

    const filteredKeys = Object.keys(route.query).filter(key => !matchingQueryParams.value.includes(key))
    const newQuery: { [key: string]: LocationQueryValue | LocationQueryValue[] | undefined } = {}
    for (const retainedKey of filteredKeys) {
      newQuery[retainedKey] = route.query[retainedKey]
    }

    const isObj = Object.prototype.toString.call(newValue) === '[object Object]'
    if (isObj) {
      for (const newValueKey of Object.keys(newValue)) {
        if (!newValue[newValueKey]) {
          continue
        }
        if (Array.isArray(queryParam)) {
          for (const p of queryParam) {
            newQuery[`${p}[${newValueKey}]`] = newValue[newValueKey]
          }
        }
        else {
          newQuery[`${queryParam}[${newValueKey}]`] = newValue[newValueKey]
        }
      }
    }
    else if (newValue && (!Array.isArray(newValue) || newValue.length)) {
      if (Array.isArray(queryParam)) {
        for (const p of queryParam) {
          newQuery[p] = newValue
        }
      }
      else {
        newQuery[queryParam] = newValue
      }
    }

    debounced = debounce(async () => {
      await router.replace({ query: newQuery })
    }, ops?.delay || 10)
    await debounced()
  })

  return {
    model,
  }
}
