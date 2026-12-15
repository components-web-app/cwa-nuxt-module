// Blocks programmatic navigation away from a site page while editing, unless it carries cwa_force.
import type { RouteLocationNormalized, Router } from 'vue-router'
import type { AdminStore, CwaAdminStoreInterface } from '../storage/stores/admin/admin-store'

export default class NavigationGuard {
  private programmatic = false
  private readonly _adminStore: CwaAdminStoreInterface
  public constructor(private router: Router, adminStoreDefinition: AdminStore, private readonly payload?: { error?: unknown }) {
    this.extendRouteMethods()
    this._adminStore = adminStoreDefinition.useStore()
  }

  private extendRouteMethods() {
    ['push', 'go', 'back', 'forward', 'replace'].forEach((methodName) => {
      // @ts-expect-error
      const routerFn: (...args: any[]) => any = this.router[methodName]
      // @ts-expect-error
      this.router[methodName] = (...args) => {
        this.programmatic = true
        return routerFn.apply(this.router, args)
      }
    })
  }

  private isRouteForcedNavigation(toRoute: RouteLocationNormalized) {
    return toRoute.query?.cwa_force === 'true'
      || toRoute.params?.cwa_force === 'true'
  }

  private allowNavigation(toRoute: RouteLocationNormalized) {
    return this.isRouteForcedNavigation(toRoute)
      || !this.programmatic
      || !this.navigationDisabled
  }

  public get navigationDisabled() {
    return this.adminStore.state.isEditing && !this.payload?.error && !this.router.currentRoute.value.meta.cwa?.admin
  }

  public get adminNavigationGuardFn() {
    return (toRoute: RouteLocationNormalized, fromRoute: RouteLocationNormalized) => {
      try {
        const hasCwaForceQuery = !!toRoute.query && 'cwa_force' in toRoute.query
        const isQueryOnlyChange = fromRoute && toRoute.path === fromRoute.path && toRoute.hash === fromRoute.hash

        if (!this.allowNavigation(toRoute) && !isQueryOnlyChange) {
          return false
        }

        if (!hasCwaForceQuery) {
          return true
        }

        delete toRoute.query.cwa_force
        return {
          path: toRoute.path,
          query: toRoute.query,
          hash: toRoute.hash,
        }
      }
      finally {
        this.programmatic = false
      }
    }
  }

  private get adminStore() {
    return this._adminStore
  }
}
