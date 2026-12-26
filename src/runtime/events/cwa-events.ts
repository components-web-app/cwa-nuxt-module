// The CWA event dispatcher: told and handled events by priority, and wrappers around content actions.
import { getCurrentScope, onScopeDispose } from 'vue'
import type { CwaAction, CwaActionName, CwaEventMap, CwaEventName, CwaEventMode } from './event-map'

export const CWA_PRIORITY = { OUTERMOST: 1000, DEFAULT: 0, INNERMOST: -1000 } as const

export const HANDLED_TIME_LIMIT = 2000
export const WRAPPER_TIME_LIMIT = 15000

type Answer<N extends CwaEventName> = CwaEventMap[N] extends { answer: infer A } ? A : never
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type
export type CwaEventHandler<N extends CwaEventName> = (payload: CwaEventMap[N]['payload']) => Answer<N> | void | Promise<Answer<N> | void>
export type CwaActionWrapper<A extends CwaActionName = CwaActionName> = (action: Extract<CwaAction, { name: A }>, next: () => Promise<unknown>) => Promise<unknown>
export interface CwaListenOptions {
  priority?: number
  scoped?: boolean
}

interface Entry<F> {
  fn: F
  priority: number
  order: number
}

export class CwaActionStopped extends Error {}

export class CwaActionRefused extends Error {}

export function unlessStopped<T>(fallback: T) {
  return (error: unknown): T => {
    if (!(error instanceof CwaActionStopped)) {
      throw error
    }
    console.warn(error.message)
    return fallback
  }
}

export class CwaEvents {
  private readonly listeners = new Map<string, Entry<(payload: unknown) => unknown>[]>()
  private readonly wrappers = new Map<string, Entry<CwaActionWrapper>[]>()
  private added = 0
  private readonly warned = new Set<string>()

  public constructor(private readonly modes: Record<CwaEventName, CwaEventMode>) {}

  public on<N extends CwaEventName>(name: N, handler: CwaEventHandler<N>, options: CwaListenOptions = {}) {
    return this.add(this.listeners, name, handler as (payload: unknown) => unknown, options)
  }

  public wrap<A extends CwaActionName>(name: A, wrapper: CwaActionWrapper<A>, options: CwaListenOptions = {}) {
    return this.add(this.wrappers, name, wrapper as unknown as CwaActionWrapper, options)
  }

  public deprecated(old: string, replacement: string) {
    if (!import.meta.env.DEV || this.warned.has(old)) {
      return
    }
    this.warned.add(old)
    console.warn(`[CWA] '${old}' is deprecated and will be removed in 2.0.0. Use ${replacement} instead.`)
  }

  public listens(name: CwaEventName) {
    return !!this.listeners.get(name)?.length
  }

  public tell<N extends CwaEventName>(name: N, payload: CwaEventMap[N]['payload']): void {
    for (const { fn } of this.sorted(this.listeners, name)) {
      try {
        const result = fn(payload)
        if (result instanceof Promise) {
          result.catch(error => console.error(`[CWA] A listener for '${name}' failed.`, error))
        }
      }
      catch (error) {
        console.error(`[CWA] A listener for '${name}' failed.`, error)
      }
    }
  }

  public async ask<N extends CwaEventName>(name: N, payload: CwaEventMap[N]['payload']): Promise<Answer<N> | undefined> {
    for (const { fn } of this.sorted(this.listeners, name)) {
      const answer = await this.answerOf(name, fn, payload)
      if (answer !== undefined && answer !== false) {
        return answer as Answer<N>
      }
    }
    return undefined
  }

  public mode(name: CwaEventName) {
    return this.modes[name]
  }

  public async run<T>(action: CwaAction, perform: () => Promise<T>, { refused }: { refused?: (result: T) => boolean } = {}): Promise<T> {
    const chain = this.sorted(this.wrappers, action.name)
    const done: { result?: T, refused?: CwaActionRefused } = {}
    const step = async (index: number): Promise<unknown> => {
      const entry = chain[index]
      if (!entry) {
        done.result = await perform()
        if (refused?.(done.result)) {
          done.refused = new CwaActionRefused(`[CWA] The '${action.name}' action was refused.`)
          throw done.refused
        }
        return done.result
      }
      return this.within(entry.fn, action, () => step(index + 1))
    }
    await step(0).catch((error) => {
      if (error !== done.refused) {
        throw error
      }
    })
    return done.result as T
  }

  private within(wrapper: CwaActionWrapper, action: CwaAction, next: () => Promise<unknown>) {
    return new Promise<unknown>((resolve, reject) => {
      let stopped = false
      let entered = false
      const timer = setTimeout(() => {
        stopped = true
        reject(new CwaActionStopped(`[CWA] A '${action.name}' wrapper did not continue within ${WRAPPER_TIME_LIMIT}ms.`))
      }, WRAPPER_TIME_LIMIT)
      let inner: Promise<unknown> | undefined
      const guardedNext = () => {
        clearTimeout(timer)
        if (stopped) {
          return Promise.reject(new CwaActionStopped(`[CWA] The '${action.name}' action was stopped.`))
        }
        entered = true
        inner ??= next()
        return inner
      }
      const settleWithAction = (wrapperError?: { error: unknown }) => {
        inner!.then(resolve, reject)
        wrapperError && inner!.then(() => console.error(`[CWA] A '${action.name}' wrapper failed after the action.`, wrapperError.error), () => {})
      }
      Promise.resolve()
        .then(() => wrapper(action, guardedNext))
        .then(() => {
          clearTimeout(timer)
          if (stopped) {
            return
          }
          if (!entered) {
            reject(new CwaActionStopped(`[CWA] A '${action.name}' wrapper stopped the action.`))
            return
          }
          settleWithAction()
        }, (error) => {
          clearTimeout(timer)
          if (stopped) {
            return
          }
          if (entered) {
            settleWithAction({ error })
            return
          }
          reject(error instanceof CwaActionStopped ? error : new CwaActionStopped(`[CWA] A '${action.name}' wrapper stopped the action: ${(error as Error)?.message ?? error}`, { cause: error }))
        })
    })
  }

  private answerOf(name: string, fn: (payload: unknown) => unknown, payload: unknown) {
    return new Promise<unknown>((resolve) => {
      const timer = setTimeout(() => resolve(undefined), HANDLED_TIME_LIMIT)
      Promise.resolve()
        .then(() => fn(payload))
        .then((answer) => {
          clearTimeout(timer)
          resolve(answer ?? undefined)
        }, (error) => {
          clearTimeout(timer)
          console.error(`[CWA] A listener for '${name}' failed.`, error)
          resolve(undefined)
        })
    })
  }

  private add<F>(map: Map<string, Entry<F>[]>, name: string, fn: F, { priority = CWA_PRIORITY.DEFAULT, scoped }: CwaListenOptions) {
    const entry = { fn, priority, order: this.added++ }
    map.set(name, [...(map.get(name) ?? []), entry])
    const remove = () => {
      const left = (map.get(name) ?? []).filter(item => item !== entry)
      left.length ? map.set(name, left) : map.delete(name)
    }
    if (scoped && getCurrentScope()) {
      onScopeDispose(remove)
    }
    return remove
  }

  private sorted<F>(map: Map<string, Entry<F>[]>, name: string) {
    return [...(map.get(name) ?? [])].sort((a, b) => b.priority - a.priority || a.order - b.order)
  }
}
