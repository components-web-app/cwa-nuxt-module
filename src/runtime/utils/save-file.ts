// Saves text or a blob to a file in the browser through a temporary download link.
export interface SavedFile {
  name: string
  content: string | Blob
  type: string
}

export function saveFile({ name, content, type }: SavedFile) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url))
}
