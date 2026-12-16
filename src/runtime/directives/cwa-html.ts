// The v-cwa-html directive: renders sanitised HTML without Vue re-parsing it while hydrating.
import type { ObjectDirective } from 'vue'
import { sanitiseHtml } from './sanitise-html'

export const vCwaHtml: ObjectDirective<HTMLElement, string | undefined> = {
  getSSRProps: binding => ({ innerHTML: sanitiseHtml(binding.value ?? '') }),
  mounted(el, binding) {
    const value = sanitiseHtml(binding.value ?? '')
    if (el.innerHTML !== value) {
      el.innerHTML = value
    }
  },
  beforeUpdate(el, binding) {
    if (binding.value !== binding.oldValue) {
      el.innerHTML = sanitiseHtml(binding.value ?? '')
    }
  },
}
