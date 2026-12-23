<script lang="ts" setup>
import { h } from 'vue'

const PageScript = () => h('script', 'window.e2ePageScript = 1')
const TeleportScript = () => h('script', 'window.e2eTeleportScript = 1')
</script>

<template>
  <div>
    <PageScript />
    <Teleport to="body">
      <TeleportScript />
    </Teleport>
  </div>
</template>
