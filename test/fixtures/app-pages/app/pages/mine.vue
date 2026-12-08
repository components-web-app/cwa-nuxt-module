<script setup>
definePageMeta({ layout: 'mine' })
</script>

<template>
  <div style="height: 3000px">
    <p>mine page</p>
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
