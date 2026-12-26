// Attaches the admin manager to a resource's component while the user can edit, and detaches it when they can't.
import {
  getCurrentInstance,
  inject,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import type { ComponentPublicInstance, Ref, WatchStopHandle } from 'vue'
import { consola as logger } from 'consola'
import type ManageableResource from '../../admin/manageable-resource'
import type { ManageableResourceOps } from '../../admin/manageable-resource'
import { lazyImport } from '../../utils/lazy-import'
import { useCwa } from '../cwa'

const manageableResourceClass = lazyImport(() => import('../../admin/manageable-resource').then(module => module.default))

/**
 * @internal
 */
export const useCwaResourceManageable = (iri: Ref<string | undefined>, ops?: ManageableResourceOps, proxy?: ComponentPublicInstance) => {
  const useProxy = proxy || getCurrentInstance()?.proxy
  if (!useProxy) {
    throw new Error(`Cannot initialise manager for resource. Instance is not defined with iri '${iri.value}'`)
  }
  const $cwa = useCwa()
  const managerOps = ops || ref({})
  const pageDepth = inject<number>('cwa-page-own-depth', 0)

  const manageableResource = shallowRef<ManageableResource>()
  const canEdit = $cwa.auth.canEdit
  let adminActive = false

  const onManageableComponentMounted = ({ iri: iriMounted, manageable }: { iri: string, manageable: boolean }) => {
    if (manageable && iriMounted === iri.value && manageableResource.value) {
      manageableResource.value.initNewIri()
      if (iri.value) {
        $cwa.admin.resourceStackManager.refreshFocusForIri(iri.value, manageableResource.value.elements)
      }
      $cwa.admin.componentMounted(iri.value)
    }
  }

  const onComponentUpdated = ({ iri: iriUpdated }: { iri: string }) => {
    if (iriUpdated === iri.value) {
      manageableResource.value?.refreshElements()
    }
  }

  let stopListening: (() => void) | undefined

  const startManaging = (ManageableResourceClass: typeof ManageableResource) => {
    if (!adminActive) {
      return
    }
    manageableResource.value ??= new ManageableResourceClass(useProxy, $cwa, managerOps, pageDepth)
    manageableResource.value.init(iri)
    iri.value && $cwa.admin.componentMounted(iri.value)
  }

  const initAdmin = () => {
    adminActive = true
    if (manageableResourceClass.loaded) {
      startManaging(manageableResourceClass.loaded)
    }
    else {
      manageableResourceClass.load()
        .then(startManaging)
        .catch(error => logger.error('Could not load the admin manager for a resource', error))
    }
    stopListening?.()
    const stops = [
      $cwa.events.on('cwa:admin:component:mounted', onManageableComponentMounted),
      $cwa.events.on('cwa:admin:component:updated', onComponentUpdated),
    ]
    stopListening = () => stops.forEach(stop => stop())
  }

  const clearAdmin = () => {
    adminActive = false
    stopListening?.()
    stopListening = undefined
    manageableResource.value?.clear()
  }

  let stopAdminWatch: WatchStopHandle | undefined

  onMounted(() => {
    if (canEdit.value) {
      initAdmin()
    }
    stopAdminWatch = watch(canEdit, (canEditNow, couldEdit) => {
      if (canEditNow && !couldEdit) {
        initAdmin()
      }
      else if (!canEditNow && couldEdit) {
        clearAdmin()
      }
    })
  })

  onBeforeUnmount(() => {
    stopAdminWatch?.()
    clearAdmin()
  })

  return {
    manager: manageableResource,
  }
}
