// Types for a resource's media files and for what the file composables return.
import type { ComputedRef, Ref } from 'vue'

export type MediaFile = {
  contentUrl: string
  fileSize: number
  mimeType: string
  formattedFileSize: string
  imagineFilter?: string
  width?: number
  height?: number
}

export type CwaFileReturnType = {
  contentUrl: ComputedRef<string | undefined>
  displayMedia: ComputedRef<MediaFile | undefined>
  srcset: ComputedRef<string | undefined>
  handleLoad: () => void
  loaded: Ref<boolean>
}
