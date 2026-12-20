// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, nextTick, ref } from 'vue'
import { useQuerySearch } from './query-filtered-list'

function setup(start?: string) {
  const q = ref(start)
  const setQuery = vi.fn((patch: { q: string | undefined }) => {
    q.value = patch.q
  })
  let search!: ReturnType<typeof useQuerySearch>
  const wrapper = mount(defineComponent({
    setup() {
      search = useQuerySearch(() => q.value, setQuery)
      return () => null
    },
  }))
  return { q, setQuery, search, wrapper }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('useQuerySearch', () => {
  test('waits for a pause in the typing, so only what was finished is searched', async () => {
    const { search, setQuery } = setup()
    search.value = 'sa'
    await nextTick()
    vi.advanceTimersByTime(200)
    search.value = 'sam '
    await nextTick()
    vi.advanceTimersByTime(249)
    expect(setQuery).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(setQuery.mock.calls).toEqual([[{ q: 'sam' }]])
    await nextTick()
    expect(search.value).toBe('sam ')
  })

  test('typing that comes back to what is already searched changes nothing, as that would go back to the first page', async () => {
    const { search, setQuery } = setup('sam')
    search.value = 'sam s'
    await nextTick()
    search.value = 'sam'
    await nextTick()
    vi.runAllTimers()
    expect(setQuery).not.toHaveBeenCalled()
  })

  test('the box follows the address, as the browser\'s Back changes it', async () => {
    const { q, search } = setup('sam')
    q.value = undefined
    await nextTick()
    expect(search.value).toBe('')
    q.value = 'alice'
    await nextTick()
    expect(search.value).toBe('alice')
  })

  test('typing not yet searched is dropped when the list goes away, so it never changes another page\'s address', async () => {
    const { search, setQuery, wrapper } = setup()
    search.value = 'sam'
    await nextTick()
    wrapper.unmount()
    vi.runAllTimers()
    expect(setQuery).not.toHaveBeenCalled()
  })
})
