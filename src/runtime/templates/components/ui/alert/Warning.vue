<!-- A red warning alert shown to admins in place of something that cannot render. -->
<template>
  <div
    class="cwa:p-1.5"
    role="alert"
  >
    <div class="cwa:flex cwa:items-start cwa:outline-1 cwa:outline-offset-2 cwa:outline-danger-dark cwa:bg-danger-dark cwa:text-white cwa:text-sm cwa:font-bold cwa:px-4 cwa:py-3 cwa:rounded-md">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
</script>
