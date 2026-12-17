// The withFile plugin: a component's file fields, showing a held upload in their place while editing.
import { computed, reactive, shallowRef, watch } from 'vue'
import type { UnwrapNestedRefs } from 'vue'
import type { FileOpsType } from '#cwa/composables/internal/cwa-file'
import type { MediaFile, CwaFileReturnType } from '#cwa/composables/cwa-file-types'
import { useCwaFile } from '#cwa/composables/internal/cwa-file'
import { lazyImport } from '#cwa/utils/lazy-import'
import type { CwaResourcePlugin } from './cwa-component'

const heldUploads = lazyImport(() => import('#cwa/admin/saving/held-uploads'))

export type FilePluginOps = Omit<FileOpsType, 'mediaObjects'>

export const withFile = (fileOps?: FilePluginOps): CwaResourcePlugin<{
  files: Record<string, UnwrapNestedRefs<CwaFileReturnType>>
}> => {
  return (ctx) => {
    const { iri, resource, $cwa } = ctx

    const mediaObjects = computed<Record<string, MediaFile[]>>(() => {
      return resource.value?.data?._metadata?.mediaObjects ?? {}
    })

    const fileProp = fileOps?.fileProp || 'file'

    const field = useCwaFile(iri, {
      ...fileOps,
      mediaObjects,
    })

    const held = shallowRef(heldUploads.loaded)
    watch(() => $cwa.admin.isEditing, (editing) => {
      editing && !held.value && heldUploads.load().then((module) => {
        held.value = module
      })
    }, { immediate: true })
    const heldMedia = computed(() => held.value?.heldMedia($cwa, iri.value, fileProp))

    return {
      files: {
        [fileProp]: reactive({
          ...field,
          displayMedia: computed(() => heldMedia.value ?? field.displayMedia.value),
          contentUrl: computed(() => heldMedia.value?.contentUrl ?? field.contentUrl.value),
          srcset: computed(() => heldMedia.value ? undefined : field.srcset.value),
        }),
      },
    }
  }
}
