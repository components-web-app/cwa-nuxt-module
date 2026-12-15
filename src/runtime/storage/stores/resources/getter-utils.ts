// Helpers for the resources getters that count resources still being fetched.
import { CwaResourceApiStatuses } from './state'
import type { CwaResourcesStateInterface } from './state'

export class ResourcesGetterUtils {
  private readonly resourcesState: CwaResourcesStateInterface

  public constructor(resourcesState: CwaResourcesStateInterface) {
    this.resourcesState = resourcesState
  }

  public resourcesApiStateIsPending(resources: string[]): boolean {
    for (const resource of resources) {
      const resourceData = this.resourcesState.current.byId[resource]
      if (!resourceData) {
        // resources should all be initialised with an api state even if no data
        throw new Error(`The resource '${resource}' does not exist.`)
      }

      if (resourceData.apiState.status === CwaResourceApiStatuses.IN_PROGRESS) {
        return true
      }
    }
    return false
  }

  public get currentResourcesPending(): boolean {
    return this.resourcesState.current.currentIds.some(id => this.resourcesState.current.byId[id]?.apiState.status === CwaResourceApiStatuses.IN_PROGRESS)
  }

  public get totalResourcesPending(): number {
    return this.resourcesState.current.currentIds.reduce((count, id) => {
      if (this.resourcesState.current.byId[id]?.apiState.status === CwaResourceApiStatuses.IN_PROGRESS) {
        return count + 1
      }
      return count
    }, 0)
  }
}
