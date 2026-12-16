// useCwa: the app's whole Cwa instance, for what no narrower composable covers.
import { useNuxtApp } from '#imports'
import type Cwa from '#cwa/cwa'

export const useCwa = () => useNuxtApp().$cwa as Cwa
