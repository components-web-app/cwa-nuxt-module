// Sends one change at a time, keeping only the newest waiting change for each IRI.
export interface QueuedChange {
  iri: string
  endpoint: string
  untrack?: () => void
}

export interface LatestChangeQueueOps<C extends QueuedChange> {
  save: (change: C) => Promise<string | undefined>
  isHeld: () => boolean
  hold: (untrack?: () => void) => void
  queued: (change: C) => void
}

export interface LatestChangeQueue<C extends QueuedChange> {
  send: (change: C) => Promise<void>
  start: (change: C) => Promise<void>
  drop: () => string[]
  hasWaiting: () => boolean
}

export function latestChangeQueue<C extends QueuedChange>(ops: LatestChangeQueueOps<C>): LatestChangeQueue<C> {
  const waiting = new Map<string, C>()
  let episode: Promise<void> | undefined
  let episodes = 0

  function send(change: C): Promise<void> {
    if (!episode) {
      return start(change)
    }
    waiting.get(change.iri)?.untrack?.()
    waiting.delete(change.iri)
    waiting.set(change.iri, change)
    ops.queued(change)
    return episode
  }

  function start(change: C): Promise<void> {
    change.untrack?.()
    const sending: Promise<void> = run(change).finally(() => {
      episode === sending && (episode = undefined)
    })
    episode = sending
    return sending
  }

  async function run(first: C) {
    const id = ++episodes
    let change = first
    for (;;) {
      const savedAs = await ops.save(change)
      const [next] = waiting.values()
      if (id !== episodes || !next) {
        return
      }
      waiting.delete(next.iri)
      if (ops.isHeld()) {
        ops.hold(next.untrack)
        return
      }
      next.untrack?.()
      change = savedAs && savedAs !== change.iri && next.iri === change.iri ? { ...next, iri: savedAs, endpoint: savedAs } : next
    }
  }

  function drop() {
    const dropped = [...waiting.keys()]
    waiting.forEach(change => change.untrack?.())
    waiting.clear()
    return dropped
  }

  return { send, start, drop, hasWaiting: () => waiting.size > 0 }
}
