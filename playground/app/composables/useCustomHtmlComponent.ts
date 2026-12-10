import { computed, nextTick, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useCwaResourceModel, useCwa } from '#imports'

export const useCustomHtmlComponent = (iriRef: Ref<string>) => {
  const $cwa = useCwa()
  const stack = $cwa.admin.resourceStackManager
  const publishedOf = new Map<string, string>()

  function componentOf(iri: string | undefined) {
    if (!iri) {
      return iri
    }
    const published = $cwa.resources.findPublishedComponentIri(iri).value
    published && publishedOf.set(iri, published)
    return published ?? publishedOf.get(iri) ?? iri
  }

  const resourceModel = useCwaResourceModel<string>(iriRef, 'html')
  const disableEditor = computed(() => {
    const current = stack.currentIri.value
    const sameComponent = componentOf(current) === componentOf(iriRef.value)
    return !$cwa.admin.isEditing || (current !== iriRef.value && (stack.forcePublishedVersion.value === true || !sameComponent))
  })

  // instantly update focus when the UI sze changes
  watch([disableEditor, resourceModel.model], async () => {
    await nextTick()
    $cwa.admin.resourceStackManager.redrawFocus()
  }, {
    flush: 'post',
  })

  const editorReady = ref(false)
  watch(() => $cwa.admin.isEditing, (editing) => {
    editing || (editorReady.value = false)
  })

  return {
    resourceModel,
    disableEditor,
    editorReady,
  }
}
