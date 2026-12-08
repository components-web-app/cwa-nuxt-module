<script setup>
definePageMeta({ cwa: { layout: 'e2e' } })
</script>

<template>
  <div style="height: 3000px">
    <p>shell page</p>
    <NuxtLink to="/real">
      To real
    </NuxtLink>
    <NuxtLink to="/slow-missing">
      To missing
    </NuxtLink>
    <NuxtLink to="/shell">
      To shell
    </NuxtLink>
  </div>
</template>
