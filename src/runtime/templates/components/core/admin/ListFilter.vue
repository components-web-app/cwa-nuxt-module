<!-- An admin list's toolbar: search, filters, the Create button and, on a phone, the sort menu. -->
<template>
  <div
    class="cwa:mx-auto cwa:w-full cwa:max-w-6xl cwa:px-4 cwa:pb-4 cwa:sm:px-8"
    data-testid="list-toolbar"
  >
    <div class="cwa:flex cwa:flex-col cwa:gap-3 cwa:md:flex-row cwa:md:items-center">
      <div class="cwa:flex cwa:gap-3 cwa:md:contents">
        <div class="cwa:min-w-0 cwa:flex-1 cwa:md:max-w-sm">
          <SearchField
            v-model="searchModel"
            :label="searchLabel"
          />
        </div>
        <CwaUiButton
          v-if="createNoun"
          variant="solid"
          :icon="PlusIcon"
          :label="capitalise(createNoun)"
          :aria-label="`Create ${createNoun}`"
          class="cwa:md:order-last cwa:md:ms-auto"
          data-testid="list-create"
          @click="$emit('add')"
        />
      </div>
      <div class="cwa:flex cwa:flex-wrap cwa:items-center cwa:gap-3">
        <slot name="filters" />
        <CwaUiSelect
          v-for="choice in shownChoices"
          :key="choice.key"
          :model-value="chosenValue(route.query, choice) ?? null"
          :label="choice.label"
          label-hidden
          nullable
          :none-label="`Any ${choice.label.toLowerCase()}`"
          highlight-chosen
          width="sm"
          :options="choice.options"
          :data-testid="`list-choice-${choice.key}`"
          @update:model-value="choose(choice, $event)"
        />
        <CwaUiButton
          v-if="clearable"
          variant="ghost"
          label="Clear filters"
          data-testid="list-clear-choices"
          @click="router.replace({ query: withoutFilters(route.query, ['search']) })"
        />
        <CwaUiSelect
          v-if="sort.options.value.length > 1"
          v-model="sort.option.value"
          label="Sort"
          label-hidden
          width="sm"
          class="cwa:md:hidden"
          :options="sort.options.value"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { capitalise } from '#cwa/utils/text'
import SearchField from '#cwa/templates/components/core/ui/SearchField.vue'
import CwaUiSelect from '#cwa/templates/components/ui/Select.vue'
import CwaUiButton from '#cwa/templates/components/ui/Button.vue'
import PlusIcon from '#cwa/templates/components/ui/icon/PlusIcon.vue'
import { useListSort } from '#cwa/templates/components/core/admin/list-sort'
import type { ListOrder } from '#cwa/templates/components/core/admin/list-sort'
import type { ListColumn } from '#cwa/templates/components/core/admin/ListContent.vue'
import { activeFilterKeys, chosenValue, withoutFilters } from '#cwa/templates/components/core/admin/list-choices'
import type { ListChoice } from '#cwa/templates/components/core/admin/list-choices'
import { useCwaQueryBoundModel } from '#cwa/composables/cwa-query-bound-model'

const props = defineProps<{
  columns: ListColumn[]
  defaultOrder?: ListOrder
  sortableFields?: string[]
  searchLabel: string
  createNoun?: string
  choices?: ListChoice[]
  parameters?: string[]
}>()

defineEmits<{
  add: []
}>()

defineSlots<{
  filters?(): any
}>()

const route = useRoute()
const router = useRouter()

const shownChoices = computed(() => (props.choices ?? []).filter(({ key }) => !props.parameters || props.parameters.includes(key)))
const clearable = computed(() => !!shownChoices.value.length && activeFilterKeys(route.query, props.choices).some(key => key !== 'search'))

function choose(choice: ListChoice, value?: string | null) {
  const { page: _page, [choice.key]: _previous, ...query } = route.query
  router.replace({ query: value ? { ...query, [choice.key]: value } : query })
}

const { model: searchModel } = useCwaQueryBoundModel('search', {
  delay: 250,
})

const sort = useListSort(() => props.columns, () => props.defaultOrder, () => props.sortableFields)
</script>
