// useCwaAdminItem: useItemPage for an extension's item screen, plus runAction for its buttons.
import { computed } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { useCwa } from '#cwa/composables/public/cwa'
import type { CwaConfirmOptions } from '#cwa/types/confirm'
import { useCwaToast } from '#cwa/composables/public/cwa-toast'
import { useItemPage } from './useItemPage'
import { useAdminAction } from './useAdminAction'

export interface CwaAdminItemAction {
  endpoint: string
  method?: 'POST' | 'PATCH'
  body?: unknown
  confirm?: CwaConfirmOptions
  success?: string
}

export interface CwaAdminItemOptions {
  createEndpoint: string | Ref<string>
  emit: ((evt: 'close') => void) & ((evt: 'reload') => void)
  resourceType?: string
  defaultResource: MaybeRefOrGetter<Record<string, unknown>>
  endpoint?: Ref<string | undefined>
}

export const useCwaAdminItem = (ops: CwaAdminItemOptions) => {
  const $cwa = useCwa()
  const toast = useCwaToast()
  const itemPage = useItemPage(ops)
  const { asking, busy, run } = useAdminAction()

  async function runAction(action: CwaAdminItemAction): Promise<boolean> {
    const done = await run(async () => {
      const sent = await $cwa.resourcesManager.send(action.endpoint, action.method ?? 'POST', action.body)
      if (!sent.ok) {
        return false
      }
      if (action.success) {
        toast.show({ tone: 'success', title: action.success })
      }
      await itemPage.loadResource()
      ops.emit('reload')
      return true
    }, action.confirm)
    return done ?? false
  }

  return {
    ...itemPage,
    runAction,
    actionRunning: computed(() => asking.value || busy.value),
  }
}
