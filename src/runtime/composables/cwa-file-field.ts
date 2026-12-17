// useCwaFileField: the media, URL and srcset of one file field of a resource.
import { computed, toRef } from 'vue'
import type { FileOpsType } from '#cwa/composables/internal/cwa-file'
import type { MediaFile, CwaFileReturnType } from '#cwa/composables/cwa-file-types'
import { useCwaFile } from '#cwa/composables/internal/cwa-file'
import { useCwa } from '#cwa/composables/cwa'
import type { IriProp } from './cwa-resource'

export type FileFieldOps = Omit<FileOpsType, 'mediaObjects'>

export const useCwaFileField = (props: IriProp, fileOps?: FileFieldOps): CwaFileReturnType => {
  const $cwa = useCwa()
  const iri = toRef(props, 'iri')

  const resource = computed(() => (iri.value ? $cwa.resources.getResource(iri.value).value : undefined))
  const mediaObjects = computed<Record<string, MediaFile[]>>(() => {
    return resource.value?.data?._metadata?.mediaObjects ?? {}
  })

  return useCwaFile(iri, {
    ...fileOps,
    mediaObjects,
  })
}
