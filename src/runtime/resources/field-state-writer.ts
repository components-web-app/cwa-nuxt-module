import { lazyImport } from '#cwa/utils/lazy-import'

type FieldStates = typeof import('#cwa/admin/field-states')

const fieldStates = lazyImport(() => import('#cwa/admin/field-states'))

export function writeFieldStates(write: (states: FieldStates) => void) {
  fieldStates.use(write)
}
