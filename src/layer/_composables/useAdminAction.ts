// Runs an admin action once at a time, after an optional confirm.
import { ref } from 'vue'
import { useCwaConfirm } from '#cwa/composables/public/cwa-confirm'
import type { CwaConfirmOptions } from '#cwa/types/confirm'

export const useAdminAction = () => {
  const confirm = useCwaConfirm()
  const asking = ref(false)
  const busy = ref(false)

  async function run<T>(work: () => Promise<T>, confirmOptions?: CwaConfirmOptions): Promise<T | undefined> {
    if (asking.value || busy.value) {
      return undefined
    }
    if (confirmOptions) {
      asking.value = true
      try {
        if (!await confirm(confirmOptions)) {
          return undefined
        }
      }
      finally {
        asking.value = false
      }
    }
    busy.value = true
    try {
      return await work()
    }
    finally {
      busy.value = false
    }
  }

  return { asking, busy, run }
}
