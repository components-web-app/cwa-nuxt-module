import { describe, expect, test, vi } from 'vitest'
import { lazyImport } from './lazy-import'

describe('lazyImport', () => {
  test('does not import until load is called', () => {
    const importer = vi.fn(() => Promise.resolve('module'))
    const lazy = lazyImport(importer)
    expect(importer).not.toHaveBeenCalled()
    expect(lazy.loaded).toBeUndefined()
  })

  test('imports once however many times load is called, and exposes the module synchronously afterwards', async () => {
    const importer = vi.fn(() => Promise.resolve('module'))
    const lazy = lazyImport(importer)
    const first = lazy.load()
    const second = lazy.load()
    expect(lazy.loaded).toBeUndefined()
    expect(await first).toBe('module')
    expect(await second).toBe('module')
    expect(importer).toHaveBeenCalledOnce()
    expect(lazy.loaded).toBe('module')
  })

  test('resolves callers in the order they asked', async () => {
    const lazy = lazyImport(() => Promise.resolve('module'))
    const order: number[] = []
    await Promise.all([1, 2, 3].map(caller => lazy.load().then(() => order.push(caller))))
    expect(order).toEqual([1, 2, 3])
  })

  test('a failed import can be retried', async () => {
    const importer = vi.fn()
      .mockImplementationOnce(() => Promise.reject(new Error('chunk failed')))
      .mockImplementationOnce(() => Promise.resolve('module'))
    const lazy = lazyImport(importer)
    await expect(lazy.load()).rejects.toThrow('chunk failed')
    expect(lazy.loaded).toBeUndefined()
    expect(await lazy.load()).toBe('module')
    expect(importer).toHaveBeenCalledTimes(2)
  })
})

describe('lazyImport use', () => {
  test('runs at once once loaded, and before that waits, running in the order asked, a use made while waiting ones run going after them', async () => {
    const lazy = lazyImport(() => Promise.resolve('module'))
    const order: string[] = []

    lazy.use(() => {
      order.push('first')
      lazy.use(() => order.push('made by first'))
    })
    lazy.use(module => order.push(`second ${module}`))
    expect(order).toEqual([])

    await lazy.load()
    expect(order).toEqual(['first', 'second module', 'made by first'])
    lazy.use(() => order.push('third'))
    expect(order).toEqual(['first', 'second module', 'made by first', 'third'])
  })

  test('a use that throws does not stop the ones after it', async () => {
    const lazy = lazyImport(() => Promise.resolve('module'))
    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => rejections.push(reason)
    process.on('unhandledRejection', onRejection)
    const after = vi.fn()

    lazy.use(() => {
      throw new Error('broken')
    })
    lazy.use(after)
    await lazy.load()
    await new Promise(resolve => setTimeout(resolve))
    process.off('unhandledRejection', onRejection)

    expect(after).toHaveBeenCalledWith('module')
    expect(rejections).toEqual([new Error('broken')])
  })

  test('a failed import drops what waited, and a later use loads again', async () => {
    const importer = vi.fn()
      .mockImplementationOnce(() => Promise.reject(new Error('chunk failed')))
      .mockImplementationOnce(() => Promise.resolve('module'))
    const lazy = lazyImport(importer)
    const dropped = vi.fn()
    const later = vi.fn()

    lazy.use(dropped)
    await expect(lazy.load()).rejects.toThrow('chunk failed')
    lazy.use(later)
    await lazy.load()

    expect(dropped).not.toHaveBeenCalled()
    expect(later).toHaveBeenCalledWith('module')
  })
})
