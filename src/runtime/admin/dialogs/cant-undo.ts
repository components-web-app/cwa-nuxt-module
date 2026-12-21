// The confirm line, bold and red, saying that a delete can't be undone.
import type { CwaConfirmLine } from '#cwa/types/confirm'

export function cantUndo(text = 'This can\'t be undone.'): CwaConfirmLine {
  return { text, emphasis: 'danger' }
}
