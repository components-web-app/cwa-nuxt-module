// Deletes a page or page data from its dialog, after a confirm saying what goes with it.
import { computed, ref } from 'vue'
import type { Ref } from 'vue'
import { navigateTo } from '#imports'
import { useCwa } from '#cwa/composables/public/cwa'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import { fetchTemplateCounts, pageDeleteConfirmLines, pageDeleteLines } from '#cwa/admin/pages/page-delete'
import type { PageDeleteFacts } from '#cwa/admin/pages/page-delete'
import type { CwaResource } from '#cwa/resources/resource-utils'
import type { DialogForm } from '#cwa/templates/components/core/ui/dialog-form'
import type { TempCwaResource, useItemPage } from '#cwa-layer/_composables/useItemPage'
import type { useParentPageDataLoader } from '#cwa-layer/_composables/useParentPageDataLoader'

type DataLoader = ReturnType<typeof useParentPageDataLoader>

export interface PageDeleteOptions {
  resource: Ref<TempCwaResource | CwaResource | undefined>
  form: DialogForm
  isPage: Ref<boolean>
  isDisplayedPage: Ref<boolean>
  name: Ref<string>
  title: Ref<string>
  parentPages: Ref<CwaResource[] | undefined>
  dataTypes: DataLoader['dataTypes']
  fqcnToEntrypointKey: DataLoader['fqcnToEntrypointKey']
  deleteResource: ReturnType<typeof useItemPage>['deleteResource']
}

export function usePageDelete({ resource, form, isPage, isDisplayedPage, name, title, parentPages, dataTypes, fqcnToEntrypointKey, deleteResource }: PageDeleteOptions) {
  const $cwa = useCwa()
  const confirm = useCwaConfirm()
  const counts = ref<Pick<PageDeleteFacts, 'templatePages' | 'addresses'>>({})
  const checkingDelete = ref(false)

  const listingLink = computed(() => {
    if (isPage.value) {
      return { name: '_cwa-pages', query: { cwa_force: 'true' } }
    }
    const key = resource.value?.['@type'] ? fqcnToEntrypointKey(resource.value['@type']) : undefined
    return key
      ? { name: '_cwa-data-type', params: { type: key }, query: { cwa_force: 'true' } }
      : { name: '_cwa-data', query: { cwa_force: 'true' } }
  })

  const deleteFacts = computed<PageDeleteFacts>(() => {
    const route = resource.value?.route as string | undefined
    return {
      template: !!resource.value?.isTemplate,
      ...counts.value,
      hasRoute: !!route,
      routePath: route ? $cwa.resources.getResource(route).value?.data?.path : undefined,
      nested: (parentPages.value ?? []).filter(page => page.parentPage === resource.value?.['@id']).length,
    }
  })

  const deleteSentence = computed(() => pageDeleteLines(deleteFacts.value).map(line => line.text).join(' ') || undefined)

  async function dataEndpoints() {
    const docs = await $cwa.getApiDocumentation()
    return (dataTypes.value ?? [])
      .map(type => fqcnToEntrypointKey(type.resourceClass))
      .map(key => key ? docs?.entrypoint?.[key] : undefined)
      .filter((endpoint): endpoint is string => !!endpoint)
  }

  async function refreshCounts() {
    const iri = resource.value?.['@id']
    if (!iri || !resource.value?.isTemplate) {
      counts.value = {}
      return
    }
    counts.value = await fetchTemplateCounts($cwa, iri, dataEndpoints())
  }

  async function deletePage() {
    if (checkingDelete.value) {
      return
    }
    checkingDelete.value = true
    const iri = resource.value?.['@id']
    const [notice] = await Promise.all([
      iri ? import('#cwa/admin/dialogs/resource-confirm').then(({ editingNotice }) => editingNotice($cwa, iri)).catch(() => undefined) : undefined,
      refreshCounts(),
    ])
    checkingDelete.value = false
    const confirmed = await confirm({
      title: `Delete “${name.value || title.value}”?`,
      lines: [...(notice ? [{ text: notice }] : []), ...pageDeleteConfirmLines(deleteFacts.value, form.unsavedFields.length)],
      keep: 'Don\'t delete',
      go: 'Delete page',
      typed: name.value.trim() ? { noun: 'page name', value: name.value } : undefined,
    })
    if (!confirmed) {
      return
    }
    const destination = listingLink.value
    const onDeleted = isDisplayedPage.value
      ? async () => {
        form.discard()
        await navigateTo(destination)
      }
      : () => form.discard()
    return deleteResource(undefined, onDeleted, true)
  }

  return { checkingDelete, deleteSentence, refreshCounts, deletePage }
}
