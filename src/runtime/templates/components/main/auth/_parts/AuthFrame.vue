<!-- The full-page frame around an auth card: dark background, logo and phone gutter. -->
<template>
  <div
    v-if="framed"
    class="cwa:flex cwa:min-h-full cwa:flex-col cwa:justify-center cwa:bg-stone-950 cwa:px-4 cwa:py-12 cwa:sm:px-6 cwa:lg:px-8"
  >
    <CwaLogo
      aria-hidden="true"
      class="cwa:mx-auto cwa:h-12 cwa:w-auto cwa:max-w-full cwa:px-4 cwa:text-fg-muted"
    />

    <component
      :is="main ? 'main' : 'div'"
      class="cwa:mt-8 cwa:w-full cwa:sm:mx-auto cwa:sm:max-w-md"
    >
      <slot />
    </component>
  </div>
  <slot v-else />
</template>

<script setup lang="ts">
const { framed = true, main = true } = defineProps<{
  framed?: boolean
  main?: boolean
}>()

defineSlots<{
  default(): any
}>()
</script>
