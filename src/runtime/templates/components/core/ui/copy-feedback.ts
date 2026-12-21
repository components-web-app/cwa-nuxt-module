// Copies text to the clipboard and gives a Copy button the icon for how it went, for two seconds.
import { computed, h, onScopeDispose, ref } from 'vue'
import CopyGlyph from './CopyGlyph.vue'
import StateGlyph from './StateGlyph.vue'

export const COPY_FEEDBACK_TIME = 2000

const popIn = 'cwa:transition-[scale,opacity] cwa:duration-(--cwa-duration-base) cwa:ease-out cwa:starting:scale-50 cwa:starting:opacity-0 cwa:motion-reduce:transition-none'

const CopiedGlyph = () => h(StateGlyph, { kind: 'saved', class: popIn })
const FailedGlyph = () => h(StateGlyph, { kind: 'error', class: popIn })

export function useCopyFeedback() {
  const result = ref<'copied' | 'failed'>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  function show(now: 'copied' | 'failed') {
    clearTimeout(timer)
    if (stopped) {
      return
    }
    result.value = now
    timer = setTimeout(() => {
      result.value = undefined
    }, COPY_FEEDBACK_TIME)
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      show('copied')
      return true
    }
    catch {
      show('failed')
      return false
    }
  }

  onScopeDispose(() => {
    stopped = true
    clearTimeout(timer)
  })

  const icon = computed(() => result.value === 'copied' ? CopiedGlyph : result.value === 'failed' ? FailedGlyph : CopyGlyph)

  return { copy, icon }
}
