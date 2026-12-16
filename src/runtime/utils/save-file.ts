// Saves text to a file in the browser through a temporary download link.
export function saveFile({ name, text, type }: { name: string, text: string, type: string }) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url))
}
