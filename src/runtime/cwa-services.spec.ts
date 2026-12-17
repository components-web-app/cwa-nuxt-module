import { describe, expect, test, vi } from 'vitest'
import { computed, effectScope, onScopeDispose, ref, watch } from 'vue'
import { CwaServices } from './cwa-services'

describe('CwaServices: the per-Cwa services, made on first use and disposed of together', () => {
  test('a service is made once, on first use, and every later caller gets the same one', () => {
    const services = new CwaServices()
    const create = vi.fn(() => ({ path: '/about' }))

    const first = services.get('sitePath', create)

    expect(services.get('sitePath', () => ({ path: '/elsewhere' }))).toBe(first)
    expect(create).toHaveBeenCalledOnce()
  })

  test('two Cwa instances never share a service', () => {
    const one = new CwaServices()
    const other = new CwaServices()

    one.get('sitePath', () => ({ path: '/' })).path = '/about'

    expect(other.get('sitePath', () => ({ path: '/' })).path).toBe('/')
  })

  test('a service keeps its watchers when the scope its Cwa or its first caller was in is stopped', () => {
    const plugin = effectScope()
    const services = plugin.run(() => new CwaServices())!
    const source = ref(0)
    const seen: number[] = []
    const component = effectScope()

    plugin.stop()
    component.run(() => services.get('sitePath', () => {
      watch(source, value => seen.push(value), { flush: 'sync' })
      return { path: '/' }
    }))
    component.stop()
    source.value = 1

    expect(seen).toEqual([1])
  })

  test('disposing stops every watcher and computed its services made and runs their clean-up', () => {
    const services = new CwaServices()
    const source = ref(0)
    const seen: number[] = []
    const cleanUp = vi.fn()
    let doubled: { value: number } | undefined
    services.get('sitePath', () => {
      watch(source, value => seen.push(value), { flush: 'sync' })
      doubled = computed(() => source.value * 2)
      onScopeDispose(cleanUp)
      return { path: '/' }
    })
    expect(doubled!.value).toBe(0)

    services.dispose()
    source.value = 3

    expect(seen).toEqual([])
    expect(cleanUp).toHaveBeenCalledOnce()
  })

  test('after disposing, a service asked for again is made afresh and is disposed of by the next dispose', () => {
    const services = new CwaServices()
    const first = services.get('sitePath', () => ({ path: '/' }))
    services.dispose()

    const source = ref(0)
    const seen: number[] = []
    const second = services.get('sitePath', () => {
      watch(source, value => seen.push(value), { flush: 'sync' })
      return { path: '/' }
    })
    source.value = 1
    services.dispose()
    source.value = 2

    expect(second).not.toBe(first)
    expect(seen).toEqual([1])
  })
})
