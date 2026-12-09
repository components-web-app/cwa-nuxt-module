import { shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import type Cwa from '#cwa/cwa'

export interface PasswordPolicy {
  minLength: number
  maxLength: number
  notCompromised: boolean
}

interface Loaded {
  policy: ShallowRef<PasswordPolicy | undefined>
  request?: Promise<void>
}

const loaded = new WeakMap<object, Loaded>()

function readPolicy(answer: unknown): PasswordPolicy | undefined {
  const { minLength, maxLength, notCompromised } = (answer ?? {}) as Record<string, unknown>
  if (!Number.isInteger(minLength) || (minLength as number) < 1 || !Number.isInteger(maxLength) || (maxLength as number) < (minLength as number) || typeof notCompromised !== 'boolean') {
    return undefined
  }
  return { minLength: minLength as number, maxLength: maxLength as number, notCompromised }
}

export function passwordPolicy($cwa: Pick<Cwa, 'cwaFetch'>): Readonly<ShallowRef<PasswordPolicy | undefined>> {
  let entry = loaded.get($cwa)
  if (!entry) {
    entry = { policy: shallowRef() }
    loaded.set($cwa, entry)
  }
  const current = entry
  if (!current.policy.value && !current.request) {
    current.request = $cwa.cwaFetch.fetch('/_/password_policy')
      .then((answer) => {
        current.policy.value = readPolicy(answer)
      })
      .catch(() => undefined)
      .finally(() => {
        current.request = undefined
      })
  }
  return current.policy
}
