// Re-reads a resource when its scheduled go-live passes, timed from the API's own Expires and Date headers, never the browser clock.
export const GO_LIVE_SPREAD_MS = 5000

const LONGEST_TIMER_MS = 2 ** 31 - 1

export interface GoLiveHeaders {
  get(name: string): string | null
}

interface GoLiveOptions {
  revalidate: (iris: string[]) => unknown
  onScreen: (iri: string) => boolean
  spread?: () => number
}

function httpTime(value: string | null) {
  const time = value ? Date.parse(value) : Number.NaN
  return Number.isNaN(time) ? undefined : time
}

export class GoLive {
  private offset = 0
  private clockKnown = false
  private readonly due = new Map<string, { at: number, fired?: boolean }>()
  private timer?: ReturnType<typeof setTimeout>
  private readonly onVisible = () => document.visibilityState === 'visible' && this.schedule()

  constructor(private readonly options: GoLiveOptions) {}

  public observe(iri: string, headers: GoLiveHeaders, receivedAt = Date.now()) {
    const date = httpTime(headers.get('date'))
    const at = httpTime(headers.get('expires'))
    if (date === undefined || (!this.due.size && at === undefined)) {
      return
    }
    this.offset = date + (Number(headers.get('age')) || 0) * 1000 - receivedAt
    this.clockKnown = true
    const entry = this.due.get(iri)
    if (at !== undefined && at > date) {
      this.due.set(iri, { at })
    }
    else if (entry && this.hasGoneLive(iri)) {
      entry.fired = true
    }
    else {
      this.due.delete(iri)
    }
    this.schedule()
  }

  public hydrate(scheduled: Record<string, string>) {
    const carried: string[] = []
    for (const [iri, expires] of Object.entries(scheduled)) {
      const at = httpTime(expires)
      if (at !== undefined && !this.due.has(iri)) {
        this.due.set(iri, { at })
        carried.push(iri)
      }
    }
    if (this.clockKnown) {
      this.schedule()
      return
    }
    const onScreen = carried.filter(iri => this.options.onScreen(iri))
    onScreen.length && this.options.revalidate(onScreen)
  }

  public pushed(iri: string) {
    const entry = this.due.get(iri)
    if (entry && entry.at <= this.serverNow()) {
      this.due.delete(iri)
      this.schedule()
    }
  }

  public hasGoneLive(iri: string) {
    const entry = this.due.get(iri)
    return !!entry && entry.at <= this.serverNow()
  }

  public stop() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.due.clear()
    document.removeEventListener('visibilitychange', this.onVisible)
  }

  private serverNow() {
    return Date.now() + this.offset
  }

  private schedule() {
    clearTimeout(this.timer)
    this.timer = undefined
    const waiting = [...this.due.values()].filter(entry => !entry.fired)
    if (!waiting.length || !this.clockKnown) {
      document.removeEventListener('visibilitychange', this.onVisible)
      return
    }
    document.addEventListener('visibilitychange', this.onVisible)
    const next = Math.min(...waiting.map(entry => entry.at))
    const spread = (this.options.spread ?? (() => Math.random() * GO_LIVE_SPREAD_MS))()
    this.timer = setTimeout(() => this.fire(), Math.min(Math.max(0, next - this.serverNow()) + spread, LONGEST_TIMER_MS))
  }

  private fire() {
    this.timer = undefined
    const now = this.serverNow()
    const ready: string[] = []
    for (const [iri, entry] of this.due) {
      if (!entry.fired && entry.at <= now) {
        entry.fired = true
        this.options.onScreen(iri) && ready.push(iri)
      }
    }
    ready.length && this.options.revalidate(ready)
    this.schedule()
  }
}
