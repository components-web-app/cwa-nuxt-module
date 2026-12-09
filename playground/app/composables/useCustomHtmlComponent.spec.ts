// @vitest-environment nuxt
import { describe, expect, test, vi } from 'vitest'
import { computed, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useCustomHtmlComponent } from './useCustomHtmlComponent'

const LIVE = '/component/html_contents/1'
const DRAFT = '/component/html_contents/1-draft'

const cwa = vi.hoisted(() => ({ current: undefined as unknown }))

mockNuxtImport('useCwa', () => () => cwa.current)
mockNuxtImport('useCwaResourceModel', () => () => ({ model: ref() }))

function selected({ iri, current, forced, editing = true }: { iri: string, current?: string, forced?: boolean, editing?: boolean }) {
  const admin = { isEditing: editing, resourceStackManager: { currentIri: ref(current), forcePublishedVersion: ref(forced), redrawFocus: vi.fn() } }
  cwa.current = { admin, resources: { findPublishedComponentIri: (at: string) => computed(() => ({ [DRAFT]: LIVE, [LIVE]: LIVE } as Record<string, string>)[at]) } }
  return useCustomHtmlComponent(ref(iri)).disableEditor.value
}

describe('useCustomHtmlComponent: when the reference editor can be typed into (#606)', () => {
  test('a draft and its live version are one component while the selection catches up', () => {
    expect([selected({ iri: LIVE, current: DRAFT }), selected({ iri: DRAFT, current: LIVE })]).toEqual([false, false])
  })

  test('the draft stays read-only while the admin has chosen to edit the published version', () => {
    expect([selected({ iri: DRAFT, current: LIVE, forced: true }), selected({ iri: LIVE, current: LIVE, forced: true })]).toEqual([true, false])
  })

  test('another component, nothing selected or edit mode off keeps it read-only', () => {
    expect([
      selected({ iri: LIVE, current: '/component/html_contents/2' }),
      selected({ iri: LIVE }),
      selected({ iri: LIVE, current: LIVE, editing: false }),
    ]).toEqual([true, true, true])
  })
})
