// Applies other editors' Mercure updates in place and raises conflicts on fields with unsent changes.
import { nextTick } from 'vue'
import type Cwa from '#cwa/cwa'
import type { CwaResourcesStoreInterface } from '#cwa/storage/stores/resources/resources-store'
import type { CwaResource } from '#cwa/resources/resource-utils'
import { CwaResourceTypes, getResourceTypeFromIri } from '#cwa/resources/resource-utils'
import { carryTypingToLive, modelEditors } from '#cwa/resources/model-editors'
import type { ModelEditor, RemoteFieldChange, RemoteUser } from '#cwa/resources/model-editors'
import { peerName, usePresence } from '#cwa/admin/realtime/presence'
import type { ApiResourceEvent } from '#cwa/resources/resources-manager'

export const CLIENT_ID_HEADER = 'X-CWA-Client-Id'

export interface RemoteChangeEvent {
  resource: CwaResource
  user?: RemoteUser
  changedFields: string[]
  accept: () => void
}

export type RemoteChangeHandler = (event: RemoteChangeEvent) => void

export interface RemoteRemoval {
  iri: string
  kind: 'draft' | 'component'
  published: boolean
  liveIri?: string
  unsavedMoved?: Promise<boolean>
}

export type RemoteRemovalHandler = (removal: RemoteRemoval) => (() => Promise<void>) | undefined

interface Subscription {
  iri: () => string | undefined
  handler: RemoteChangeHandler
}

export interface RealtimeState {
  clientId: string
  subscriptions: Set<Subscription>
}

interface Conflict {
  iri: string
  remote: CwaResource
  stored: unknown
}

const IGNORED_FIELDS = ['@id', '@context', '_metadata']
const VERSION_FIELDS = ['publishedAt', 'publishedResource', 'draftResource', 'componentPositions', 'componentGroups', 'createdAt', 'modifiedAt']

function createClientId() {
  if (globalThis.crypto.randomUUID) {
    return globalThis.crypto.randomUUID()
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0F) | 0x40
  bytes[8] = (bytes[8]! & 0x3F) | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function realtimeState($cwa: Cwa): RealtimeState {
  return $cwa.services.get('remoteChanges', () => ({ clientId: createClientId(), subscriptions: new Set() }))
}

export function subscribeToRemoteChanges($cwa: Cwa, iri: () => string | undefined, handler: RemoteChangeHandler) {
  const subscription = { iri, handler }
  const { subscriptions } = realtimeState($cwa)
  subscriptions.add(subscription)
  return () => {
    subscriptions.delete(subscription)
  }
}

function isSame(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}

function changedFieldsOf(current: CwaResource | undefined, remote: CwaResource) {
  const fields = new Set([...Object.keys(current ?? {}), ...Object.keys(remote)])
  return [...fields].filter(field => !IGNORED_FIELDS.includes(field) && !isSame(current?.[field], remote[field]))
}

function userOf($cwa: Cwa, resource: CwaResource): RemoteUser | undefined {
  const userId = resource._metadata?.lastWrite?.userId
  if (!userId) {
    return
  }
  const name = usePresence($cwa).nameOf(userId)
  const isSelf = userId === $cwa.auth.user?.['@id']
  return name ? { id: userId, name, isSelf } : { id: userId, isSelf }
}

export class RemoteChanges {
  private readonly conflicts = new Map<ModelEditor, Conflict>()
  private readonly latest = new Map<string, CwaResource>()
  private readonly offs: (() => void)[] = []
  private readonly removalHandlers = new Set<RemoteRemovalHandler>()

  constructor(private readonly $cwa: Cwa, private readonly store: CwaResourcesStoreInterface) {}

  public get clientId() {
    return realtimeState(this.$cwa).clientId
  }

  public connect() {
    this.disconnect()
    this.offs.push(
      this.$cwa.cwaFetch.setWriteHeader(CLIENT_ID_HEADER, this.clientId),
      this.$cwa.resourcesManager.onPreconditionFailed((event, iri, resource) => this.refused(event, iri, resource)),
    )
  }

  public disconnect() {
    this.offs.splice(0).forEach(off => off())
  }

  public onRemoved(handler: RemoteRemovalHandler) {
    this.removalHandlers.add(handler)
    return () => {
      this.removalHandlers.delete(handler)
    }
  }

  public isOwnEcho(resource: CwaResource) {
    return resource._metadata?.lastWrite?.clientId === this.clientId
  }

  public receive(resource: CwaResource, path: string | undefined, wentLive?: boolean): Promise<void> {
    const iri = resource['@id']
    if (Object.keys(resource).length === 1) {
      return wentLive ? this.wentLive(iri, resource, path) : this.removed(iri, resource, path)
    }
    if (getResourceTypeFromIri(iri) === CwaResourceTypes.COMPONENT_GROUP) {
      const stored = this.stored(iri)
      return this.$cwa.resourcesManager.groupWritesSettled(iri).then(() => {
        this.stored(iri) === stored && this.apply(resource, path)
      })
    }
    this.apply(resource, path)
    return Promise.resolve()
  }

  private stored(iri: string | undefined): CwaResource | undefined {
    return iri ? this.store.current.byId[iri]?.data : undefined
  }

  private sameResource(iri: string, resource?: CwaResource) {
    const links = [resource?.publishedResource, resource?.draftResource].filter((link): link is string => typeof link === 'string')
    return [...new Set([...this.store.findAllPublishableIris(iri), ...links])]
  }

  private editorsOf(iri: string, resource?: CwaResource) {
    const iris = this.sameResource(iri, resource)
    return modelEditors(this.$cwa).filter((editor) => {
      const editorIri = editor.iri()
      return !!editorIri && iris.includes(editorIri)
    })
  }

  private saveInPlace(resource: CwaResource, path: string | undefined) {
    const iri = resource['@id']
    const draft = this.stored(this.store.publishedToDraftIris[iri])
    this.store.saveResource({ resource, path, isNew: true })
    this.store.mergeNewResource(iri)
    const stored = this.stored(iri)
    stored && stored._metadata?.version !== resource._metadata?.version && this.store.saveResource({ resource: { ...stored, _metadata: resource._metadata } })
    draft && !this.store.publishedToDraftIris[iri] && this.store.saveResource({ resource: draft })
  }

  private refused(event: ApiResourceEvent, iri: string, resource: CwaResource) {
    const target = resource['@id']
    const toDraft = target !== iri
    const fields = Object.keys(('data' in event && event.data) || {})
    const editors = modelEditors(this.$cwa).filter(editor => editor.iri() === iri && fields.includes(editor.field()) && editor.hasLocalChange())
    const current = this.stored(target)
    const kept = toDraft ? {} : Object.fromEntries(editors.map(editor => [editor.field(), current?.[editor.field()]]))
    this.latest.set(target, resource)
    this.store.saveResource({ resource: { ...resource, ...kept } })
    const user = userOf(this.$cwa, resource)
    editors.forEach((editor) => {
      toDraft && editor.moveTo(iri, target)
      this.raise(editor, target, resource, user, target)
    })
    return !!editors.length
  }

  private apply(resource: CwaResource, path: string | undefined) {
    const iri = resource['@id']
    if (this.isOwnEcho(resource)) {
      this.saveInPlace(resource, path)
      return
    }
    const current = this.stored(iri)
    const changedFields = changedFieldsOf(current ?? this.stored(resource.publishedResource), resource)
    const user = userOf(this.$cwa, resource)
    const conflicting = this.editorsOf(iri, resource).filter((editor) => {
      const field = editor.field()
      const editorStored = this.stored(editor.iri())
      return editor.hasUnsentChange() && changedFields.includes(field) && !!editorStored && !isSame(editorStored[field], resource[field])
    })
    const held = conflicting.filter(editor => editor.iri() === iri)

    this.latest.set(iri, resource)
    const cleared = this.clearConflicts(iri)
    const kept = Object.fromEntries(held.map(editor => [editor.field(), current?.[editor.field()]]))
    this.saveInPlace({ ...resource, ...kept }, path)
    conflicting.forEach(editor => this.raise(editor, iri, resource, user))
    cleared.filter(editor => !conflicting.includes(editor) && editor.hasUnsentChange()).forEach(editor => editor.submit())

    if (!changedFields.length) {
      return
    }
    const iris = this.sameResource(iri, resource)
    for (const { iri: subscribed, handler } of realtimeState(this.$cwa).subscriptions) {
      const subscribedIri = subscribed()
      if (subscribedIri && (iris.includes(subscribedIri) || this.sameResource(subscribedIri).includes(iri))) {
        handler({ resource, user, changedFields, accept: () => this.acceptAll(iri, resource) })
      }
    }
  }

  private raise(editor: ModelEditor, iri: string, remote: CwaResource, user: RemoteUser | undefined, editorIri = editor.iri()!) {
    const conflict: Conflict = { iri, remote, stored: this.stored(editorIri)?.[editor.field()] }
    const change: RemoteFieldChange = {
      user,
      name: peerName(user?.name, !!user?.isSelf),
      value: editor.value(remote),
      accept: () => {
        this.resolve(editor, conflict, true)
      },
      keep: () => this.resolve(editor, conflict, false),
    }
    this.conflicts.set(editor, conflict)
    editor.conflict({ iri: editorIri, change })
  }

  private clearConflicts(iri: string, onEditorsOfIri = false) {
    const cleared: ModelEditor[] = []
    for (const [editor, conflict] of this.conflicts) {
      if (conflict.iri === iri || (onEditorsOfIri && editor.iri() === iri)) {
        this.conflicts.delete(editor)
        editor.conflict(undefined)
        cleared.push(editor)
      }
    }
    return cleared
  }

  private async resolve(editor: ModelEditor, conflict: Conflict, accept: boolean): Promise<void> {
    if (this.conflicts.get(editor) !== conflict) {
      return
    }
    this.conflicts.delete(editor)
    editor.conflict(undefined)

    if (!accept) {
      return editor.submit()
    }
    const { iri, remote } = conflict
    const field = editor.field()
    const current = this.stored(editor.iri())
    if (current && !isSame(current[field], conflict.stored)) {
      editor.adopt(editor.value(remote))
      return
    }
    editor.discardLocal()
    editor.iri() === iri && current && this.store.saveResource({ resource: { ...current, [field]: remote[field] } })
  }

  private acceptAll(iri: string, remote: CwaResource) {
    if (this.latest.get(iri) !== remote) {
      return
    }
    for (const [editor, conflict] of this.conflicts) {
      if (conflict.iri === iri) {
        this.resolve(editor, conflict, true)
      }
    }
  }

  private async wentLive(iri: string, resource: CwaResource, path: string | undefined) {
    const liveIri = this.stored(iri)?.publishedResource
    this.latest.delete(iri)
    const cleared = this.clearConflicts(iri, true)
    typeof liveIri === 'string' && carryTypingToLive(this.$cwa, iri, liveIri)
    this.store.saveResource({ resource, path, isNew: true })
    this.store.mergeNewResource(iri)
    typeof liveIri === 'string' && this.$cwa.admin.resourceStackManager.followPublished(iri, liveIri)
    if (cleared.length) {
      await nextTick()
      cleared.filter(editor => editor.hasUnsentChange()).forEach(editor => editor.submit())
    }
  }

  private async removed(iri: string, resource: CwaResource, path: string | undefined) {
    const draft = this.stored(iri)
    const liveIri = draft?.publishedResource
    const live = typeof liveIri === 'string' ? this.stored(liveIri) : undefined
    const unsaved = modelEditors(this.$cwa).filter(editor => editor.iri() === iri && editor.hasLocalChange())
    const patch = Object.fromEntries(unsaved.map(editor => [editor.field(), editor.localPatch()]))
    typeof liveIri === 'string' && live && carryTypingToLive(this.$cwa, iri, liveIri)
    unsaved.forEach((editor) => {
      editor.discardLocal()
    })
    this.latest.delete(iri)
    this.clearConflicts(iri, true)

    let moved: (saved: boolean) => void = () => {}
    const removal: RemoteRemoval = {
      iri,
      kind: live ? 'draft' : 'component',
      published: !!live && changedFieldsOf(draft, live).every(field => VERSION_FIELDS.includes(field)),
      liveIri: live ? liveIri as string : undefined,
      unsavedMoved: unsaved.length
        ? new Promise<boolean>((resolve) => {
            moved = resolve
          })
        : undefined,
    }
    const afterRemoval = [...this.removalHandlers].map(handler => handler(removal))

    this.store.saveResource({ resource, path, isNew: true })
    this.store.mergeNewResource(iri)

    const handled = afterRemoval.map(after => after?.())
    if (unsaved.length) {
      const saved = live && await this.$cwa.resourcesManager.updateResource({ endpoint: `${liveIri}?published=false`, data: patch, requestCompleteFn: answer => unsaved.forEach(editor => editor.handOver(answer?.['@id'])) })
      saved && unsaved.forEach(editor => editor.moveTo(live['@id'], saved['@id']))
      moved(!!saved)
    }
    await Promise.all(handled)
  }
}
