<!-- Shows text with the first match of a search term marked. -->
<script setup lang="ts">
import { computed } from 'vue'
import { matchIndex } from './search-match'

const props = defineProps<{ text: string, term: string }>()

const at = computed(() => matchIndex(props.text, props.term))
</script>

<template>
  <template v-if="at < 0">
    {{ text }}
  </template>
  <template v-else>
    {{ text.slice(0, at) }}<mark class="cwa:bg-accent-tint cwa:font-[650] cwa:text-fg">{{ text.slice(at, at + term.length) }}</mark>{{ text.slice(at + term.length) }}
  </template>
</template>
