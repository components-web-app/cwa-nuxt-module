// Announces messages through the nearest live region.
import { inject, ref } from 'vue'
import { announceKey } from './field-keys'
import type { Announce } from './field-keys'

export function createAnnouncer(delay = 100) {
  const message = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  function announce(text: string) {
    clearTimeout(timer)
    message.value = ''
    timer = setTimeout(() => {
      message.value = text
    }, delay)
  }
  return { message, announce }
}

export function useAnnounce(): Announce {
  return inject(announceKey, () => {})
}
