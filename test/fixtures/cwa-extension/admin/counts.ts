import { onScopeDispose, ref } from 'vue'

export default () => {
  const counts = ref<Record<string, number>>({ delivery: 2 })
  const add = () => {
    counts.value = { ...counts.value, delivery: (counts.value.delivery ?? 0) + 1 }
  }
  window.addEventListener('fixture:delivery-waiting', add)
  onScopeDispose(() => window.removeEventListener('fixture:delivery-waiting', add))
  return counts
}
