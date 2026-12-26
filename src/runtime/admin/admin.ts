// The $cwa.admin service: edit mode, the admin commands, the component events and the resource stack manager.
import mitt from 'mitt'
import { watch } from 'vue'
import type { App } from 'vue'
import throttle from 'lodash-es/throttle'
import type { DebouncedFunc } from 'lodash-es/debounce'
import type { AdminStore, CwaAdminStoreInterface } from '../storage/stores/admin/admin-store'
import type { ResourcesStore } from '../storage/stores/resources/resources-store'
import type { Resources } from '../resources/resources'
import ResourceStackManager from './resource-stack-manager'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'

export type ReorderEvent = {
  positionIri: string
  location: 'previous' | 'next' | number
}

type Commands = {
  redrawFocus: undefined
  selectResource: string
  reorder: ReorderEvent
}

type LegacyEvents = Commands & {
  manageableComponentMounted: string
  componentMounted: string
  componentUpdated: string
}

type LegacyHandler = (value: never) => void

const LEGACY_EVENTS = {
  manageableComponentMounted: { name: 'cwa:admin:component:mounted', manageable: true },
  componentMounted: { name: 'cwa:admin:component:mounted', manageable: false },
  componentUpdated: { name: 'cwa:admin:component:updated' },
} as const

export default class Admin {
  private readonly stackManagerInstance: ResourceStackManager
  private readonly commands = mitt<Commands>()
  private throttledRedrawEmitFn: undefined | DebouncedFunc<() => void>
  private readonly _adminStore: CwaAdminStoreInterface
  private readonly legacyRemovers = new Map<string, Map<LegacyHandler, () => void>>()

  public constructor(adminStoreDefinition: AdminStore, resourcesStoreDefinition: ResourcesStore, resources: Resources, vueApp: App, private readonly events = new CwaEvents(CWA_EVENTS)) {
    this.stackManagerInstance = new ResourceStackManager(adminStoreDefinition, resourcesStoreDefinition, resources, vueApp)
    this.redrawFocus = this.redrawFocus.bind(this)
    this.emitRedraw = this.emitRedraw.bind(this)
    this.redrawListen()
    this._adminStore = adminStoreDefinition.useStore()
  }

  public get eventBus() {
    this.events.deprecated('$cwa.admin.eventBus', 'useCwaEvents().on(\'cwa:admin:component:…\') and the $cwa.admin methods selectResource(), redrawFocus() and reorder()')
    return {
      on: <K extends keyof LegacyEvents>(name: K, handler: (value: LegacyEvents[K]) => void) => this.legacyOn(name, handler as LegacyHandler),
      off: <K extends keyof LegacyEvents>(name: K, handler: (value: LegacyEvents[K]) => void) => {
        this.legacyRemovers.get(name)?.get(handler as LegacyHandler)?.()
        this.legacyRemovers.get(name)?.delete(handler as LegacyHandler)
      },
      emit: <K extends keyof LegacyEvents>(name: K, value?: LegacyEvents[K]) => this.legacyEmit(name, value),
    }
  }

  public get resourceStackManager() {
    return this.stackManagerInstance
  }

  public selectResource(iri: string) {
    this.commands.emit('selectResource', iri)
  }

  public reorder(event: ReorderEvent) {
    this.commands.emit('reorder', event)
  }

  public redrawFocus() {
    if (!this.throttledRedrawEmitFn) {
      this.throttledRedrawEmitFn = throttle(() => this.commands.emit('redrawFocus'), 40, {
        leading: true,
        trailing: true,
      })
    }
    this.throttledRedrawEmitFn()
  }

  /** @deprecated use redrawFocus() */
  public emitRedraw() {
    this.events.deprecated('$cwa.admin.emitRedraw()', '$cwa.admin.redrawFocus()')
    this.redrawFocus()
  }

  /** @internal */
  public onSelectResource(handler: (iri: string) => void) {
    return this.listen('selectResource', handler)
  }

  /** @internal */
  public onReorder(handler: (event: ReorderEvent) => void) {
    return this.listen('reorder', handler)
  }

  /** @internal */
  public onRedrawFocus(handler: () => void) {
    return this.listen('redrawFocus', handler)
  }

  /** @internal */
  public componentMounted(iri: string, manageable = false) {
    this.events.tell('cwa:admin:component:mounted', { iri, manageable })
  }

  /** @internal */
  public componentUpdated(iri: string) {
    this.events.tell('cwa:admin:component:updated', { iri })
  }

  public emptyStack() {
    this.resourceStackManager.completeStack({ clickTarget: window }, false)
    this.resourceStackManager.showManager.value = false
  }

  public toggleEdit(editing?: boolean): void {
    if (editing === false || (editing === undefined && this.isEditing)) {
      this.emptyStack()
    }
    this.adminStore.toggleEdit(editing)
  }

  private visitAllowed: string | undefined

  public get visitPath() {
    return this.visitAllowed
  }

  public allowVisit(path: string) {
    this.visitAllowed = path
  }

  public get isEditing() {
    return this.adminStore.state.isEditing
  }

  private get adminStore() {
    return this._adminStore
  }

  private listen<K extends keyof Commands>(name: K, handler: (value: Commands[K]) => void) {
    this.commands.on(name, handler)
    return () => this.commands.off(name, handler)
  }

  private legacyOn(name: keyof LegacyEvents, handler: LegacyHandler) {
    const event = LEGACY_EVENTS[name as keyof typeof LEGACY_EVENTS]
    const remove = event
      ? this.events.on(event.name, (payload) => {
          if (!('manageable' in event) || (payload as { manageable: boolean }).manageable === event.manageable) {
            handler(payload.iri as never)
          }
        })
      : this.listen(name as keyof Commands, handler as (value: unknown) => void)
    const forName = this.legacyRemovers.get(name) ?? new Map()
    forName.set(handler, remove)
    this.legacyRemovers.set(name, forName)
  }

  private legacyEmit(name: keyof LegacyEvents, value: unknown) {
    if (name === 'redrawFocus') {
      this.commands.emit('redrawFocus')
    }
    else if (name === 'selectResource') {
      this.selectResource(value as string)
    }
    else if (name === 'reorder') {
      this.reorder(value as ReorderEvent)
    }
    else if (name === 'componentUpdated') {
      this.componentUpdated(value as string)
    }
    else {
      this.componentMounted(value as string, name === 'manageableComponentMounted')
    }
  }

  private redrawListen() {
    this.events.on('cwa:admin:component:mounted', this.redrawFocus)
    watch(() => ([
      this.resourceStackManager.showManager.value,
      this.resourceStackManager.isEditingLayout.value,
    ]), this.redrawFocus)
  }
}
