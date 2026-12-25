import { afterEach, describe, expect, test, vi } from 'vitest'
import { effectScope } from 'vue'
import { CwaActionRefused, CwaEvents, CWA_PRIORITY } from './cwa-events'

declare module './event-map' {
  interface CwaEventMap {
    'cwa:test:told': { payload: { n: number } }
    'cwa:test:handled': { payload: { n: number }, answer: string }
  }
}

const modes = { 'cwa:test:told': 'told', 'cwa:test:handled': 'handled' } as const

function events() {
  return new CwaEvents(modes as never)
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('listeners', () => {
  test('run highest priority first, and equal priorities in the order they were added', () => {
    const bus = events()
    const order: string[] = []
    bus.on('cwa:test:told', () => order.push('low'), { priority: -5 })
    bus.on('cwa:test:told', () => order.push('first default'))
    bus.on('cwa:test:told', () => order.push('high'), { priority: 10 })
    bus.on('cwa:test:told', () => order.push('second default'))
    bus.tell('cwa:test:told', { n: 1 })
    expect(order).toEqual(['high', 'first default', 'second default', 'low'])
  })

  test('the remover takes a listener out', () => {
    const bus = events()
    const handler = vi.fn()
    const remove = bus.on('cwa:test:told', handler)
    remove()
    bus.tell('cwa:test:told', { n: 1 })
    expect(handler).not.toHaveBeenCalled()
  })

  test('a listener removed while an event is told still runs for that event only', () => {
    const bus = events()
    const second = vi.fn()
    let removeSecond = () => {}
    bus.on('cwa:test:told', () => removeSecond())
    removeSecond = bus.on('cwa:test:told', second)
    bus.tell('cwa:test:told', { n: 1 })
    bus.tell('cwa:test:told', { n: 2 })
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('told', () => {
  test('a throwing listener is logged and the others still run, without being waited for', async () => {
    const bus = events()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let resolveSlow = () => {}
    const after = vi.fn()
    bus.on('cwa:test:told', () => {
      throw new Error('broken')
    })
    bus.on('cwa:test:told', () => new Promise<void>((resolve) => {
      resolveSlow = resolve
    }))
    bus.on('cwa:test:told', () => Promise.reject(new Error('rejected')))
    bus.on('cwa:test:told', after)
    expect(bus.tell('cwa:test:told', { n: 1 })).toBeUndefined()
    expect(after).toHaveBeenCalledWith({ n: 1 })
    await Promise.resolve()
    expect(error).toHaveBeenCalledTimes(2)
    resolveSlow()
  })
})

describe('handled', () => {
  test('the first answer stops the rest', async () => {
    const bus = events()
    const later = vi.fn(() => 'later')
    bus.on('cwa:test:handled', () => undefined, { priority: 2 })
    bus.on('cwa:test:handled', async () => 'first', { priority: 1 })
    bus.on('cwa:test:handled', later)
    await expect(bus.ask('cwa:test:handled', { n: 1 })).resolves.toBe('first')
    expect(later).not.toHaveBeenCalled()
  })

  test('false and null count as no answer, so the next listener is still asked', async () => {
    const bus = events()
    bus.on('cwa:test:handled', () => false as never, { priority: 2 })
    bus.on('cwa:test:handled', () => null as never, { priority: 1 })
    bus.on('cwa:test:handled', () => 'last')
    await expect(bus.ask('cwa:test:handled', { n: 1 })).resolves.toBe('last')
  })

  test('a listener that throws or runs out of time counts as no answer and the next is asked', async () => {
    vi.useFakeTimers()
    const bus = events()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    bus.on('cwa:test:handled', () => {
      throw new Error('broken')
    }, { priority: 3 })
    bus.on('cwa:test:handled', () => new Promise<string>(() => {}), { priority: 2 })
    bus.on('cwa:test:handled', () => 'answered')
    const answer = bus.ask('cwa:test:handled', { n: 1 })
    await vi.advanceTimersByTimeAsync(1999)
    let settled = false
    answer.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(answer).resolves.toBe('answered')
  })

  test('with no listener answering there is no answer', async () => {
    const bus = events()
    bus.on('cwa:test:handled', () => undefined)
    await expect(bus.ask('cwa:test:handled', { n: 1 })).resolves.toBeUndefined()
  })
})

describe('wrappers', () => {
  test('nest by priority, outermost first, with the innermost right around the action', async () => {
    const bus = events()
    const order: string[] = []
    const around = (name: string) => async (_action: unknown, next: () => Promise<unknown>) => {
      order.push(`${name} in`)
      const result = await next()
      order.push(`${name} out`)
      return result
    }
    bus.wrap('publish', around('inner'), { priority: CWA_PRIORITY.INNERMOST })
    bus.wrap('publish', around('outer'), { priority: CWA_PRIORITY.OUTERMOST })
    bus.wrap('publish', around('middle'))
    bus.wrap('delete', around('other action'))
    const result = await bus.run({ name: 'publish', iri: '/component/a', targetIri: '/component/a' }, async () => {
      order.push('action')
      return 'stored'
    })
    expect(result).toBe('stored')
    expect(order).toEqual(['outer in', 'middle in', 'inner in', 'action', 'inner out', 'middle out', 'outer out'])
  })

  test('each wrapper is given the action', async () => {
    const bus = events()
    const wrapper = vi.fn((_action, next) => next())
    bus.wrap('delete', wrapper)
    const action = { name: 'delete', iri: '/component/a', targetIri: '/component/a', recoverable: true } as const
    await bus.run(action, async () => undefined)
    expect(wrapper).toHaveBeenCalledWith(action, expect.any(Function))
  })

  test('a wrapper that calls next without waiting for it still waits for the action, and its failure still fails the run', async () => {
    const bus = events()
    const order: string[] = []
    let finish!: (value: string) => void
    bus.wrap('publish', async (_action, next) => {
      void next()
    })
    const running = bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, () => new Promise<string>((resolve) => {
      finish = resolve
    })).then((result) => {
      order.push(result)
    })
    await Promise.resolve()
    await Promise.resolve()
    order.push('not yet')
    finish('stored')
    await running
    expect(order).toEqual(['not yet', 'stored'])

    await expect(bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, async () => {
      throw new Error('refused')
    })).rejects.toThrow('refused')
  })

  test('a wrapper that catches the action\'s failure cannot turn it into a success, and one that throws after a success leaves it a success', async () => {
    const bus = events()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const remove = bus.wrap('delete', async (_action, next) => {
      await next().catch(() => undefined)
    })
    await expect(bus.run({ name: 'delete', iri: '/a', targetIri: '/a', recoverable: false }, async () => {
      throw new Error('refused')
    })).rejects.toThrow('refused')
    remove()
    bus.wrap('delete', async (_action, next) => {
      await next()
      throw new Error('after')
    })
    await expect(bus.run({ name: 'delete', iri: '/a', targetIri: '/a', recoverable: false }, async () => 'gone')).resolves.toBe('gone')
    expect(error).toHaveBeenCalledOnce()
  })

  test('when the module refuses the action, every wrapper\'s next rejects with CwaActionRefused and the run still gives back the action\'s result', async () => {
    const bus = events()
    const seen: unknown[] = []
    bus.wrap('publish', async (_action, next) => {
      await next().catch((error) => {
        seen.push(error)
        throw error
      })
    }, { priority: CWA_PRIORITY.OUTERMOST })
    bus.wrap('publish', async (_action, next) => {
      await next()
    })

    const result = await bus.run({ name: 'publish', iri: '/component/a', targetIri: '/component/a' }, async () => undefined, { refused: published => !published })

    expect(result).toBeUndefined()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBeInstanceOf(CwaActionRefused)
    expect((seen[0] as Error).message).toBe('[CWA] The \'publish\' action was refused.')
  })

  test('a result is a refusal only when the run says what one looks like, so an action that returns nothing on success is not refused', async () => {
    const bus = events()
    const nexts: unknown[] = []
    bus.wrap('restore', async (_action, next) => {
      nexts.push(await next())
    })

    await bus.run({ name: 'restore', iri: '/component/a', targetIri: '/component/a', from: 'trash' }, async () => undefined)
    await bus.run({ name: 'restore', iri: '/component/a', targetIri: '/component/a', from: 'trash' }, async () => 'kept', { refused: result => !result })

    expect(nexts).toEqual([undefined, 'kept'])
  })

  test('the action\'s own result is returned, whatever a wrapper returns', async () => {
    const bus = events()
    bus.wrap('publish', async (_action, next) => {
      await next()
      return 'ignored'
    })
    await expect(bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, async () => 'stored')).resolves.toBe('stored')
  })

  test('a wrapper that does not call next, or throws, stops the action', async () => {
    const bus = events()
    const action = vi.fn(async () => 'stored')
    const remove = bus.wrap('publish', async () => undefined)
    await expect(bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, action)).rejects.toThrow()
    remove()
    bus.wrap('publish', async () => {
      throw new Error('locked elsewhere')
    })
    await expect(bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, action)).rejects.toThrow('locked elsewhere')
    expect(action).not.toHaveBeenCalled()
  })

  test('the time limit counts only until next is called', async () => {
    vi.useFakeTimers()
    const bus = events()
    const action = vi.fn(() => new Promise<string>(resolve => setTimeout(() => resolve('stored'), 20000)))
    const remove = bus.wrap('publish', async (_a, next) => next())
    const slowAction = bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, action)
    await vi.advanceTimersByTimeAsync(20000)
    await expect(slowAction).resolves.toBe('stored')
    remove()

    action.mockClear()
    bus.wrap('publish', async (_a, next) => {
      await new Promise(resolve => setTimeout(resolve, 16000))
      return next()
    })
    const slowWrapper = bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, action)
    const stopped = expect(slowWrapper).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(15000)
    await stopped
    await vi.advanceTimersByTimeAsync(1000)
    expect(action).not.toHaveBeenCalled()
  })

  test('the action runs once and finally runs once, whether it succeeds or fails', async () => {
    const bus = events()
    const released = vi.fn()
    bus.wrap('publish', async (_a, next) => {
      try {
        return await next()
      }
      finally {
        released()
      }
    })
    const action = vi.fn(async () => 'stored')
    await bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, action)
    await expect(bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, async () => {
      throw new Error('refused')
    })).rejects.toThrow('refused')
    expect(action).toHaveBeenCalledTimes(1)
    expect(released).toHaveBeenCalledTimes(2)
  })

  test('calling next twice runs the action once', async () => {
    const bus = events()
    const action = vi.fn(async () => 'stored')
    bus.wrap('publish', async (_a, next) => {
      await next()
      return next()
    })
    await expect(bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, action)).resolves.toBe('stored')
    expect(action).toHaveBeenCalledTimes(1)
  })
})

describe('scopes', () => {
  test('a listener or wrapper added in a scope is removed when the scope ends', async () => {
    const bus = events()
    const handler = vi.fn()
    const wrapper = vi.fn((_a, next) => next())
    const scope = effectScope()
    scope.run(() => {
      bus.on('cwa:test:told', handler, { scoped: true })
      bus.wrap('publish', wrapper, { scoped: true })
    })
    scope.stop()
    bus.tell('cwa:test:told', { n: 1 })
    await bus.run({ name: 'publish', iri: '/a', targetIri: '/a' }, async () => undefined)
    expect(handler).not.toHaveBeenCalled()
    expect(wrapper).not.toHaveBeenCalled()
  })
})

describe('deprecations', () => {
  test('each old name warns once per dispatcher, and only in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('DEV', true)
    const bus = events()
    bus.deprecated('cwa:extend', 'cwa:build:extend')
    bus.deprecated('cwa:extend', 'cwa:build:extend')
    bus.deprecated('admin.eventBus', '$cwa.admin methods')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cwa:build:extend'))
    events().deprecated('cwa:extend', 'cwa:build:extend')
    expect(warn).toHaveBeenCalledTimes(3)
    vi.stubEnv('DEV', false)
    events().deprecated('cwa:extend', 'cwa:build:extend')
    expect(warn).toHaveBeenCalledTimes(3)
    vi.unstubAllEnvs()
  })
})
