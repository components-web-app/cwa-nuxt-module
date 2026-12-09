import * as Y from 'yjs'
import { createDocument } from '@tiptap/core'
import type { ParseOptions, Schema } from '@tiptap/pm/model'
import { yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { createYSync, decodeUpdate } from './y-sync'
import type { YSyncData } from './y-sync'
import { FIELD, seedUpdate } from './y-seed'
import { htmlHash } from './y-state'
import type { StoredCollaborationState } from './y-state'

export type YSessionStart = 'joined' | 'current' | 'ahead' | 'stale'

export interface YSessionState {
  load: () => Promise<StoredCollaborationState | undefined>
  create: (update: Uint8Array, html: string | null | undefined) => Promise<'created' | 'exists' | 'failed'>
  save: (html: string | null | undefined) => Promise<boolean>
}

interface Session {
  doc: Y.Doc
  sync: ReturnType<typeof createYSync>
  state: YSessionState
  loaded: Promise<boolean>
  ready: Promise<YSessionStart>
  base?: Uint8Array
  refs: number
  closed: boolean
  started: boolean
  claimed: boolean
  saves: (string | null)[]
  start: YSessionStart
  closing?: ReturnType<typeof setTimeout>
}

export interface YSessionOptions {
  send: (data: YSyncData) => boolean
  others: () => boolean
  html: () => string | null | undefined
  schema: Schema
  parseOptions?: ParseOptions
  state: (doc: Y.Doc) => YSessionState
  outside?: (html: string | null | undefined) => boolean
  joinMs?: number
  answerMs?: number
}

const STORED = Symbol('y-session-stored')
const LINGER_MS = 3000
export const ANSWER_MS = 5000
const tabs = new WeakMap<object, Map<string, Session>>()

function decoded(stored: StoredCollaborationState | undefined) {
  return stored && { update: decodeUpdate(stored.state), htmlHash: stored.htmlHash }
}

async function startingState(session: Session, loaded: string | null | undefined, { schema, parseOptions }: YSessionOptions) {
  const stored = await session.state.load()
  if (stored || session.closed) {
    return decoded(stored)
  }
  const update = seedUpdate(loaded, schema, undefined, parseOptions)
  const created = await session.state.create(update, loaded)
  const winner = created === 'exists' && !session.closed ? await session.state.load() : undefined
  return decoded(winner) ?? { update, htmlHash: htmlHash(loaded) }
}

function answered(session: Session, ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      stop()
      clearTimeout(timer)
      resolve()
    }
    const stop = session.sync.onChange(() => session.sync.caughtUp() && done())
    const timer = setTimeout(done, ms)
  })
}

async function begin(session: Session, options: YSessionOptions, loaded: (ok: boolean) => void): Promise<YSessionStart> {
  const { others, html, schema, parseOptions, outside = () => true, answerMs = ANSWER_MS } = options
  const start = await startingState(session, html(), options)
  if (session.closed || !start) {
    return 'current'
  }
  Y.applyUpdate(session.doc, start.update, STORED)
  session.base = start.update
  const started = Y.encodeStateVector(session.doc).join()
  const brought = () => Y.encodeStateVector(session.doc).join() !== started
  const shows = (value: string | null | undefined) => yXmlFragmentToProseMirrorRootNode(session.doc.getXmlFragment(FIELD), schema).eq(createDocument(value || '', schema, parseOptions))
  const joined = session.sync.start()
  loaded(true)
  const waited = others()
  if (waited && await joined && brought()) {
    return 'joined'
  }
  if (shows(html())) {
    return 'current'
  }
  if (start.htmlHash === htmlHash(html())) {
    return 'ahead'
  }
  if (!waited && await joined && brought()) {
    return 'joined'
  }
  if (!session.sync.caughtUp() && others()) {
    await answered(session, answerMs)
  }
  const now = html()
  if (session.closed || shows(now)) {
    return 'current'
  }
  const peers = session.sync.peers().map(peer => peer.clientId)
  return !peers.length || (session.sync.isSaver(peers) && outside(now)) ? 'stale' : 'joined'
}

export function acquireYSession(tab: object, key: string, options: YSessionOptions) {
  const sessions = tabs.get(tab) ?? new Map<string, Session>()
  tabs.set(tab, sessions)
  let session = sessions.get(key)
  if (!session) {
    const doc = new Y.Doc()
    const state = options.state(doc)
    const sync = createYSync(doc, {
      send: options.send,
      joinMs: options.joinMs,
      store: () => state.save(options.html()),
      load: async () => {
        const stored = await state.load()
        return stored && decodeUpdate(stored.state)
      },
    })
    let loaded: (ok: boolean) => void = () => {}
    const created: Session = { doc, sync, state, refs: 0, closed: false, started: false, claimed: false, saves: [], start: 'current', loaded: new Promise((resolve) => {
      loaded = resolve
    }), ready: Promise.resolve('current') }
    created.ready = begin(created, options, loaded).then((start) => {
      created.started = true
      created.start = start
      return start
    }).finally(() => loaded(false))
    session = created
    sessions.set(key, session)
  }
  const held = session
  clearTimeout(held.closing)
  held.refs++
  let released = false
  return {
    doc: held.doc,
    sync: held.sync,
    state: held.state,
    saves: held.saves,
    loaded: held.loaded,
    ready: held.ready,
    get base() {
      return held.base
    },
    claim(): YSessionStart {
      if (held.claimed) {
        return 'joined'
      }
      held.claimed = true
      return held.start
    },
    release(now = false) {
      if (released) {
        return
      }
      released = true
      held.refs--
      if (held.refs) {
        return
      }
      const close = () => {
        held.closed = true
        sessions.delete(key)
        held.sync.stop()
        held.doc.destroy()
      }
      held.started && !now ? held.closing = setTimeout(close, LINGER_MS) : close()
    },
  }
}
