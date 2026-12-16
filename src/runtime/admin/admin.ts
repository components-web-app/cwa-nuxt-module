// The $cwa.admin service: edit mode, the admin event bus and the resource stack manager.
import mitt from 'mitt'
import type { Emitter } from 'mitt'
import { watch } from 'vue'
import type { App } from 'vue'
import throttle from 'lodash-es/throttle'
import type { DebouncedFunc } from 'lodash-es/debounce'
import type { AdminStore, CwaAdminStoreInterface } from '../storage/stores/admin/admin-store'
import type { ResourcesStore } from '../storage/stores/resources/resources-store'
import type { Resources } from '../resources/resources'
import ResourceStackManager from './resource-stack-manager'

export type ReorderEvent = {
  positionIri: string
  location: 'previous' | 'next' | number
}

type Events = {
  redrawFocus: undefined
  manageableComponentMounted: string
  componentMounted: string
  componentUpdated: string
  selectResource: string
  reorder: ReorderEvent
}

export default class Admin {
  private readonly stackManagerInstance: ResourceStackManager
  private readonly emitter: Emitter<Events>
  private throttledRedrawEmitFn: undefined | DebouncedFunc<() => void>
  private readonly _adminStore: CwaAdminStoreInterface

  public constructor(adminStoreDefinition: AdminStore, resourcesStoreDefinition: ResourcesStore, resources: Resources, vueApp: App) {
    this.emitter = mitt<Events>()
    this.stackManagerInstance = new ResourceStackManager(adminStoreDefinition, resourcesStoreDefinition, resources, vueApp)
    this.emitRedraw = this.emitRedraw.bind(this)
    this.redrawListen()
    this._adminStore = adminStoreDefinition.useStore()
  }

  public get eventBus() {
    return this.emitter
  }

  public get resourceStackManager() {
    return this.stackManagerInstance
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

  private redrawListen() {
    this.eventBus.on('componentMounted', this.emitRedraw)
    this.eventBus.on('manageableComponentMounted', this.emitRedraw)
    watch(() => ([
      this.resourceStackManager.showManager.value,
      this.resourceStackManager.isEditingLayout.value,
    ]), this.emitRedraw)
  }

  public emitRedraw() {
    if (!this.throttledRedrawEmitFn) {
      this.throttledRedrawEmitFn = throttle(this.doEmitRedraw, 40, {
        leading: true,
        trailing: true,
      })
    }
    this.throttledRedrawEmitFn()
  }

  private doEmitRedraw() {
    this.eventBus.emit('redrawFocus')
  }
}
