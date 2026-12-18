// Works out a route's locked path prefix and recommended path.
import { computed, ref, watch } from 'vue'
import slugify from 'slugify'
import { useCwa } from '#cwa/composables/cwa'
import { useRoutedAncestor } from './routed-ancestor'

export function pathOfRouteIri(iri?: string | null) {
  return iri ? iri.replace(/^.*\/_\/routes\//, '').replace(/%25(?=[0-9a-f]{2})/gi, '%') : undefined
}

function isRoutePrefix(value: unknown): value is string {
  return typeof value === 'string' && /^\/[^/]/.test(value) && !value.endsWith('/')
}

export function useRouteDefaults(page: () => Record<string, any> | undefined, className: () => string | undefined = () => page()?.['@type']) {
  const $cwa = useCwa()
  const classRoutePrefix = ref<string>()
  const shortClassName = computed(() => className()?.split('\\').pop())

  watch(shortClassName, async (name) => {
    classRoutePrefix.value = undefined
    if (!name || name === 'Page') {
      return
    }
    const docs = await $cwa.getApiDocumentation()
    const routePrefix = docs?.docs?.supportedClass?.find(supportedClass => supportedClass.title === name)?.routePrefix
    if (name === shortClassName.value) {
      classRoutePrefix.value = isRoutePrefix(routePrefix) ? routePrefix : undefined
    }
  }, { immediate: true })

  const parentIri = computed(() => page()?.parentPage || page()?.parentPageData || undefined)
  const parentResource = computed(() => parentIri.value ? $cwa.resources.getResource(parentIri.value).value : null)
  const parentName = computed(() => parentResource.value?.data?.reference || parentResource.value?.data?.title || undefined)
  const parentHasNoRoute = computed(() => !!parentIri.value && !!parentResource.value?.data && !parentResource.value.data.route)

  const routedAncestor = useRoutedAncestor(() => parentIri.value)

  const startPath = computed(() => {
    const path = pathOfRouteIri(routedAncestor.value)
    return path && path !== '/' ? path : ''
  })
  const lockedPrefix = computed(() => (startPath.value + (classRoutePrefix.value ?? '')) || undefined)

  const recommendedPath = computed(() => {
    const title = page()?.title
    if (!title) {
      return undefined
    }
    const suffix = '/' + slugify(title.toLowerCase(), { strict: true })
    return (lockedPrefix.value ?? '') + suffix
  })

  return { parentIri, parentName, parentHasNoRoute, recommendedPath, lockedPrefix }
}
