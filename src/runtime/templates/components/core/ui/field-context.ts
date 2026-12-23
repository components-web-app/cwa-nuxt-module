// Binds kit field controls to their field, model or v-model, and hands Field their props.
import { computed, getCurrentInstance, inject } from 'vue'
import type { Ref } from 'vue'
import { consola } from 'consola'
import { useCwaResourceModel } from '#cwa/composables/cwa-resource-model'
import type { ResourceModelField } from '#cwa/resources/model-editors'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import { BUSY_TEXT, EARLIER_VERSION } from '#cwa/admin/publish-permission'
import { fieldGroupKey, managerTabKey, tabMetaOnlyKey } from './field-keys'
import type { FieldWidth } from './Field.vue'

export const IDLE_STATE: CwaFieldState = Object.freeze({ status: 'idle', waiting: false, slow: false })

export interface FieldBindingProps<T> {
  field?: string
  model?: ResourceModelField<T>
  modelValue?: T | null
}

const BINDINGS = [['field', 'field'], ['model', 'model'], ['modelValue', 'model-value']] as const

export function useFieldModel<T>(props: FieldBindingProps<T>, emit: (event: 'update:modelValue', value: T | null | undefined) => void) {
  const given = Object.keys(getCurrentInstance()?.vnode.props ?? {})
  const bound = BINDINGS.filter(([camel, kebab]) => given.includes(camel) || given.includes(kebab)).map(([camel]) => camel)
  const tab = inject(managerTabKey, undefined)
  const metaOnly = inject(tabMetaOnlyKey, false)
  const group = inject(fieldGroupKey, undefined)
  let unbound = false

  if (bound.length > 1 && import.meta.env.DEV) {
    consola.error(`A kit control takes exactly one of \`field\`, \`:model\` or \`v-model\`, but was given ${bound.map(name => `\`${name}\``).join(' and ')}.`)
  }

  let fieldModel: ResourceModelField<T> | undefined
  const grouped = props.field ? group?.model(props.field) : undefined
  if (props.field && grouped) {
    tab?.register(props.field)
    fieldModel = grouped
  }
  else if (props.field) {
    if (!tab) {
      unbound = true
      import.meta.env.DEV && consola.error(`\`field="${props.field}"\` needs a CwaUiManagerTab or CwaUiDialog around it; anywhere else, bind the control with :model or v-model`)
    }
    else {
      tab.register(props.field)
      if (!metaOnly) {
        fieldModel = useCwaResourceModel<T>(tab.iri, props.field) as unknown as ResourceModelField<T>
      }
    }
  }

  const model = computed<ResourceModelField<T> | undefined>(() => fieldModel ?? props.model)
  const held = computed(() => !!model.value?.remoteChange?.value || !!model.value?.busy?.value)

  const value = computed<T | null | undefined>({
    get() {
      return model.value ? model.value.model.value : props.modelValue
    },
    set(next) {
      if (held.value) {
        return
      }
      if (model.value) {
        model.value.model.value = next
        return
      }
      emit('update:modelValue', next)
    },
  })

  const state = computed<CwaFieldState>(() => model.value?.state?.value ?? IDLE_STATE)
  const locked = computed(() => unbound || !!model.value?.readOnly?.value)

  return { model, value, state, locked, held, metaOnly }
}

export interface KitFieldProps {
  label: string
  labelHidden?: boolean
  info?: string
  description?: string
  optional?: boolean
  width?: FieldWidth
  disabled?: boolean
  disabledReason?: string
  field?: string
}

export function useFieldProps(props: KitFieldProps, { state, model, controlId, inactive }: { state: Ref<CwaFieldState>, model: Ref<ResourceModelField<any> | undefined>, controlId: string, inactive?: () => boolean }) {
  return computed(() => ({
    label: props.label,
    labelHidden: props.labelHidden,
    info: props.info,
    description: props.description,
    optional: props.optional,
    width: props.width,
    name: props.field,
    disabledReason: model.value?.readOnly?.value ? EARLIER_VERSION : model.value?.busy?.value ? BUSY_TEXT[model.value.busy.value] : props.disabled ? props.disabledReason : undefined,
    inactive: !!props.disabled || !!model.value?.readOnly?.value || !!inactive?.(),
    state: state.value,
    model: model.value,
    controlId,
  }))
}
