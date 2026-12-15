// Works out a route's locked path prefix and recommended path, and if a parent holds the page back.
import { computed, ref, watch } from 'vue'
import slugify from 'slugify'
import { useCwa } from '#cwa/composables/public/cwa'
import { getRouteLiveState, routePublicationFromResource } from '#cwa/templates/components/core/admin/route-publication'

export function pathOfRouteIri(iri?: string | null) {
  return iri ? iri.replace(/^.*\/_\/routes\//, '').replace(/%25(?=[0-9a-f]{2})/gi, '%') : undefined
}

function isRoutePrefix(value: unknown): value is string {
  return typeof value === 'string' && /^\/[^/]/.test(value) && !value.endsWith('/')
}

function useRoutedAncestor(firstIri: () => string | undefined) {
  const $cwa = useCwa()
  const ancestry = computed(() => {
    const seen = new Set<string>()
    let iri = firstIri()
    while (iri && !seen.has(iri)) {
      seen.add(iri)
      const data = $cwa.resources.getResource(iri).value?.data
      if (!data) {
        return { unloaded: iri }
      }
      if (data.route) {
        return { route: data.route as string }
      }
      iri = data.parentPage || data.parentPageData || undefined
    }
    return {}
  })

  watch(() => ancestry.value.unloaded, (iri) => {
    iri && $cwa.fetchResource({ path: iri, shallowFetch: true })
  }, { immediate: true })

  return computed(() => ancestry.value.route)
}

export function useHeldBackByParent(page: () => Record<string, any> | undefined) {
  const $cwa = useCwa()
  const loadedRoute = ref<string>()
  const ancestorRoute = useRoutedAncestor(() => {
    const data = page()
    return data?.isReachableWithoutRoute && !data.route ? data.parentPage || data.parentPageData || undefined : undefined
  })

  watch(ancestorRoute, async (iri) => {
    loadedRoute.value = undefined
    if (iri && await $cwa.fetchResource({ path: iri, shallowFetch: true }) && iri === ancestorRoute.value) {
      loadedRoute.value = iri
    }
  }, { immediate: true })

  return computed(() => {
    const route = loadedRoute.value ? $cwa.resources.getResource(loadedRoute.value).value?.data : undefined
    const state = route ? getRouteLiveState(routePublicationFromResource(route)) : 'live'
    return state === 'live' ? false : state === 'ended' ? 'ended' as const : 'not-live' as const
  })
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
