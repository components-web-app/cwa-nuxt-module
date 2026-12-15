// useCwaFormCollection: adds and removes entries of a Symfony form collection from its prototype.
import { computed, reactive, watch } from 'vue'
import type { Ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'

function replaceNameInTree(node: Record<string, any>, index: string): Record<string, any> {
  if (typeof node?.vars?.full_name === 'string') {
    node.vars.full_name = node.vars.full_name.replace(/__name__/g, index)
  }
  if (typeof node?.vars?.label === 'string' && node.vars.label.includes('__name__')) {
    delete node.vars.label
  }
  if (Array.isArray(node?.children)) {
    for (const child of node.children) {
      replaceNameInTree(child, index)
    }
  }
  return node
}

export const useCwaFormCollection = (iri: Ref<string | undefined>, collectionFullName: string) => {
  const $cwa = useCwa()

  const form = computed(() => {
    if (!iri.value) return undefined
    return $cwa.forms.getForm(iri.value).value
  })

  const formEntry = computed(() => form.value?.[collectionFullName])

  const vars = computed(() => formEntry.value?.vars)

  const _entries = reactive<string[]>([])
  const _entryKeys = new Map<string, string[]>()
  let _nextIndex = 0

  const entries = computed(() => [..._entries])

  const existingEntryPattern = new RegExp(`^${collectionFullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\[([^[\\]]+)\\]$`)

  let _seeded = false
  watch(() => _seeded ? undefined : form.value, (loadedForm) => {
    if (!loadedForm?.[collectionFullName]) return
    _seeded = true
    for (const key of Object.keys(loadedForm)) {
      const match = key.match(existingEntryPattern)
      if (!match || _entries.includes(key)) continue
      _entries.push(key)
      const index = Number(match[1])
      if (Number.isInteger(index) && index >= _nextIndex) _nextIndex = index + 1
    }
  }, { immediate: true })

  const addEntry = () => {
    const prototype = formEntry.value?.prototype
    if (!prototype || !iri.value) return
    const index = _nextIndex++
    const cloned = replaceNameInTree(JSON.parse(JSON.stringify(prototype)), String(index))
    const keys = $cwa.forms.registerLocalEntry(iri.value, cloned)
    _entryKeys.set(cloned.vars.full_name, keys)
    _entries.push(cloned.vars.full_name)
  }

  const removeEntry = (fullName: string) => {
    const idx = _entries.indexOf(fullName)
    if (idx !== -1) {
      _entries.splice(idx, 1)
      if (iri.value && _entryKeys.has(fullName)) {
        $cwa.forms.unregisterLocalEntries(iri.value, _entryKeys.get(fullName) ?? [])
      }
      _entryKeys.delete(fullName)
    }
  }

  return { entries, addEntry, removeEntry, vars }
}
