// Lists a nested page's ancestors as depths in the page dialog and switches between them.
import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import type { SelectOption } from '#cwa/composables/cwa-select'
import type { CwaResource } from '#cwa/resources/resource-utils'

export interface PageDepthsOptions {
  rootIri: Ref<string | undefined>
  confirmDiscard: () => boolean | Promise<boolean>
}

export function usePageDepths({ rootIri, confirmDiscard }: PageDepthsOptions) {
  const $cwa = useCwa()
  const displayIri = ref(rootIri.value)

  watch(rootIri, (iri) => {
    displayIri.value = iri
  })

  function stored(iri: string) {
    return $cwa.resources.getResource(iri).value
  }

  const depthChain = computed(() => {
    const chain: SelectOption[] = []
    let iri: string | null | undefined = rootIri.value
    while (iri) {
      const data: CwaResource | undefined = stored(iri)?.data
      chain.unshift({
        label: data?.reference || data?.title || iri,
        value: iri,
      })
      iri = data?.parentPage || data?.parentPageData || null
    }
    return chain
  })

  const requestedDepths = new Set<string>()
  watch(depthChain, (chain) => {
    chain.forEach(({ value }) => {
      const iri = String(value)
      if (iri === 'add' || iri === displayIri.value || stored(iri) || requestedDepths.has(iri)) {
        return
      }
      requestedDepths.add(iri)
      $cwa.fetchResource({ path: iri, shallowFetch: true }).catch(() => undefined)
    })
  }, { immediate: true })

  const depthOptions = computed(() => depthChain.value.map(option => ({ label: option.label, value: String(option.value) })))

  const displayIriModel = computed({
    get: () => displayIri.value,
    set: async (iri: string | null | undefined) => {
      if (!iri || iri === displayIri.value || !await confirmDiscard()) {
        return
      }
      displayIri.value = iri
    },
  })

  function isDepth(iri: string) {
    return depthChain.value.some(option => option.value === iri)
  }

  return { displayIri, depthChain, depthOptions, displayIriModel, isDepth }
}
