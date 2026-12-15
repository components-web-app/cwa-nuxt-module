// Loads SessionLock as an async component, so the layout names one chunk to preload.
import { defineAsyncComponent } from 'vue'

export default defineAsyncComponent(() => import('./SessionLock.vue'))
