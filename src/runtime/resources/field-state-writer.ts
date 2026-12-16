// Writes field save states through the admin field-states module, loading it on first use.
import { lazyImport } from '#cwa/utils/lazy-import'

type FieldStates = typeof import('#cwa/admin/saving/field-states')

const fieldStates = lazyImport(() => import('#cwa/admin/saving/field-states'))

export function writeFieldStates(write: (states: FieldStates) => void) {
  fieldStates.use(write)
}
