// Imports a module once on demand and runs callbacks with it, at once once it has loaded.
export interface LazyImport<T> {
  readonly loaded: T | undefined
  load: () => Promise<T>
  use: (run: (module: T) => void) => void
}

export function lazyImport<T>(importer: () => Promise<T>): LazyImport<T> {
  let loaded: T | undefined
  let pending: Promise<T> | undefined
  const waiting: ((module: T) => void)[] = []

  function runWaiting(module: T) {
    for (let run = waiting.shift(); run; run = waiting.shift()) {
      try {
        run(module)
      }
      catch (error) {
        void Promise.reject(error)
      }
    }
  }

  function load() {
    pending ??= importer().then(
      (module) => {
        runWaiting(module)
        loaded = module
        return module
      },
      (error) => {
        pending = undefined
        waiting.length = 0
        throw error
      },
    )
    return pending
  }

  return {
    get loaded() {
      return loaded
    },
    load,
    use(run) {
      if (loaded) {
        run(loaded)
        return
      }
      waiting.push(run)
      load().catch(() => {})
    },
  }
}
