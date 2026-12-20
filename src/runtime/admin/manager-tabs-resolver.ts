// Works out the manager bar's tabs for a selected component, position or group.
import { defineAsyncComponent } from 'vue'
import type { CwaResourceMeta, ManagerTab } from '#cwa/types'
import type { CwaCurrentResourceInterface } from '#cwa/storage/stores/resources/state'
import { CwaResourceTypes, getPublishedResourceState } from '#cwa/resources/resource-utils'
import { useCwa } from '#imports'
import type Cwa from '#cwa/cwa'

export const DEFAULT_TAB_ORDER = 50

const InfoTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/Info.vue'))
const GroupTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/group/Group.vue'))
const DataPageTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/position/DataPage.vue'))
const DynamicPageTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/position/DynamicPage.vue'))
const UiTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/component/Ui.vue'))
const OrderTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/component/Order.vue'))
const HistoryTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/component/History.vue'))
const PublishTab = defineAsyncComponent(() => import('#cwa/templates/components/main/admin/resource-manager/_tabs/component/Publish.vue'))

interface resolveTabsOps { resourceType?: string, resourceConfig?: CwaResourceMeta, resource: CwaCurrentResourceInterface }

export default class ManagerTabsResolver {
  private cwa: Cwa
  constructor() {
    this.cwa = useCwa()
  }

  private* getComponentGroupTabs() {
    yield GroupTab
  }

  private* getComponentPositionTabs(positionIri: string | undefined, isDynamicPosition?: boolean) {
    if (isDynamicPosition && positionIri && this.cwa.resources.pageDataIriOf(positionIri).value) {
      yield DataPageTab
      return
    }
    if (this.cwa.resources.isDynamicPage.value) {
      yield DynamicPageTab
    }
  }

  private* getComponentTabs(resource: CwaCurrentResourceInterface) {
    yield UiTab
    yield OrderTab
    if (getPublishedResourceState(resource) !== undefined) {
      yield PublishTab
    }
    if (resource.data?._metadata?.persisted !== false) {
      yield HistoryTab
    }
  }

  public resolve(ops: resolveTabsOps) {
    let tabs: ManagerTab[] = [InfoTab]
    if (ops.resourceConfig?.managerTabs) {
      tabs = [...tabs, ...ops.resourceConfig.managerTabs]
    }

    if (ops.resourceType) {
      switch (ops.resourceType) {
        case CwaResourceTypes.COMPONENT_GROUP:
          tabs = [...tabs, ...this.getComponentGroupTabs()]
          break
        case CwaResourceTypes.COMPONENT_POSITION: {
          const positionTabs = this.getComponentPositionTabs(ops.resource.data?.['@id'], ops.resource.data?._metadata.isDynamicPosition)
          if (positionTabs) {
            tabs = [...tabs, ...positionTabs]
          }
          break
        }
        default:
          tabs = [...tabs, ...this.getComponentTabs(ops.resource)]
          break
      }
    }

    return tabs
  }
}
