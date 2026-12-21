<!-- The admin header's hamburger menu: Dashboard, quick links, settings, profile and sign out. -->
<template>
  <div
    class="cwa:flex cwa:relative cwa:h-full cwa:items-center cwa:z-dialog cwa:max-sm:self-stretch"
    @keydown.esc="closeToToggle"
    @focusout="closeOnFocusLeaving"
  >
    <CwaUiHamburger
      ref="hamburger"
      v-model="showMenu"
      :controls="panelId"
      class="cwa:relative cwa:z-20 cwa:max-sm:h-full cwa:max-sm:w-14 cwa:max-sm:py-4 cwa:max-sm:box-border"
    />
    <Teleport
      to="body"
      :disabled="!onPhone"
    >
      <Transition v-bind="overlayTransition">
        <div
          v-if="onPhone && showMenu"
          data-testid="menu-scrim"
          aria-hidden="true"
          class="cwa:fixed cwa:inset-0 cwa:z-dialog cwa:bg-black/50"
          @click="showMenu = false"
        />
      </Transition>
      <Transition v-bind="onPhone ? slideFromLeft : menuTransition">
        <nav
          v-show="showMenu"
          :id="panelId"
          ref="menu"
          aria-label="Admin menu"
          class="cwa:text-light"
          :class="onPhone ? 'cwa:admin-font cwa:fixed cwa:inset-y-0 cwa:left-0 cwa:z-dialog cwa:w-[85vw] cwa:max-w-sm cwa:overflow-y-auto cwa:overscroll-contain cwa:bg-dark cwa:pt-6 cwa:pb-12 cwa:px-8' : 'cwa:absolute cwa:z-10 cwa:-top-1.5 cwa:-right-2 cwa:bg-dark cwa:pt-6 cwa:pb-12 cwa:px-12 cwa:w-[90vw] cwa:max-w-lg cwa:origin-top-right'"
          @keydown.esc="closeToToggle"
          @focusout="closeOnFocusLeaving"
        >
          <button
            v-if="onPhone"
            type="button"
            aria-label="Close menu"
            data-testid="menu-close"
            class="cwa:absolute cwa:top-0 cwa:left-0 cwa:size-14 cwa:flex cwa:items-center cwa:justify-center cwa:text-light cwa:cursor-pointer"
            :class="focusRingInset"
            @click="closeToToggle"
          >
            <XMarkIcon
              aria-hidden="true"
              class="cwa:size-6"
            />
          </button>
          <div class="cwa:text-light cwa:flex cwa:flex-col cwa:text-center cwa:gap-y-2 cwa:mb-5">
            <div class="cwa:flex cwa:justify-center cwa:opacity-[.35]">
              <CwaLogo class="cwa:h-8 cwa:w-auto" />
            </div>
            <h2 class="cwa:opacity-50 cwa:text-sm cwa:font-bold">
              {{ $cwa.config.siteName }}
            </h2>
          </div>
          <div class="cwa:flex cwa:justify-center">
            <div
              data-testid="menu-columns"
              class="cwa:flex cwa:flex-col cwa:gap-y-8 cwa:sm:flex-row cwa:sm:justify-between cwa:w-full cwa:max-w-[350px]"
            >
              <div class="cwa:mt-2">
                <h3
                  v-if="quickLinks.length"
                  class="cwa:sr-only"
                >
                  Quick links
                </h3>
                <ul class="cwa:text-xl cwa:flex cwa:flex-col cwa:gap-y-5">
                  <li>
                    <MenuPrimaryLink
                      label="Dashboard"
                      to="/_cwa"
                    >
                      <AreaIcon
                        id="dashboard"
                        class="cwa:size-7"
                      />
                    </MenuPrimaryLink>
                  </li>
                  <li
                    v-for="item in quickLinks"
                    :key="item.id"
                  >
                    <div
                      v-if="item.id === 'data' && hasPageData === undefined"
                      data-testid="menu-data-loading"
                      aria-hidden="true"
                      class="cwa:flex cwa:gap-x-2 cwa:items-center cwa:h-7 cwa:pointer-coarse:min-h-hit"
                    >
                      <div class="cwa:w-10">
                        <span class="cwa:skeleton cwa:block cwa:size-7" />
                      </div>
                      <span class="cwa:skeleton cwa:block cwa:h-3.5 cwa:w-12" />
                    </div>
                    <MenuPrimaryLink
                      v-else
                      :label="item.label"
                      :to="item.to"
                    >
                      <AreaIcon
                        :id="item.id"
                        :svg="item.icon"
                        class="cwa:size-7"
                      />
                    </MenuPrimaryLink>
                  </li>
                </ul>
              </div>
              <div class="cwa:flex cwa:flex-col cwa:gap-y-5">
                <div v-if="$cwa.auth.isAdmin.value || $cwa.auth.hasRole('ROLE_USER_ADMIN')">
                  <h3>Site</h3>
                  <ul class="cwa:text-sm">
                    <li>
                      <MenuLink :to="$cwa.auth.isAdmin.value ? { name: '_cwa-settings' } : { name: '_cwa-settings', hash: '#security' }">
                        {{ $cwa.auth.isAdmin.value ? 'Site settings' : 'Security log' }}
                      </MenuLink>
                    </li>
                  </ul>
                </div>
                <div>
                  <h3>Account</h3>
                  <ul class="cwa:text-sm">
                    <li>
                      <MenuLink :to="{ name: '_cwa-account' }">
                        My profile
                      </MenuLink>
                    </li>
                    <li>
                      <MenuLink @click="signOut">
                        Sign out
                      </MenuLink>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </nav>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { useSignOut } from '#cwa/admin/account/sign-out'
import AreaIcon from '#cwa/templates/components/core/admin/AreaIcon.vue'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { onClickOutside } from '@vueuse/core'
import MenuPrimaryLink from './MenuPrimaryLink.vue'
import CwaLogo from '#cwa/templates/components/main/Logo.vue'
import { useCwa } from '#cwa/composables/cwa'
import { useRoute } from '#app/composables/router'
import { useTransitions } from '#cwa/composables/internal/transitions'
import { focusRingInset } from '#cwa/templates/components/core/ui/focus-ring'
import XMarkIcon from '#cwa/templates/components/ui/icon/XMarkIcon.vue'
import { matching, SHEET_QUERY } from '#cwa/templates/components/core/ui/sheet-media'
import MenuLink from '#cwa/templates/components/main/admin/header/_parts/MenuLink.vue'
import { hasPageDataTypes } from '#cwa/admin/pages/page-data-presence'
import { topBarItems } from '#cwa/build-shared/admin-areas'
import type { CwaExtensionArea } from '#cwa/build-shared/extension-areas'
// @ts-ignore
import { extensionAreas } from '#build/cwa-extension-areas'
// @ts-ignore
import { topBarDefault } from '#build/cwa-admin-options'

const $cwa = useCwa()
const { menu: menuTransition, overlay: overlayTransition } = useTransitions()
const onPhone = matching(SHEET_QUERY)
const slideFromLeft = {
  enterFromClass: 'cwa:-translate-x-full',
  enterActiveClass: 'cwa:transition-[translate] cwa:duration-(--cwa-duration-base) cwa:ease-out cwa:motion-reduce:transition-none',
  enterToClass: 'cwa:translate-x-0',
  leaveFromClass: 'cwa:translate-x-0',
  leaveActiveClass: 'cwa:transition-[translate] cwa:duration-(--cwa-duration-base) cwa:ease-in cwa:motion-reduce:transition-none',
  leaveToClass: 'cwa:-translate-x-full',
}
const route = useRoute()

const showMenu = ref(false)
const hasPageData = ref<boolean>()

const quickLinks = computed(() => topBarItems(
  extensionAreas as CwaExtensionArea[],
  { own: $cwa.auth.user?.adminPreferences?.topBar, developer: topBarDefault },
  { hasRole: role => $cwa.auth.hasRole(role), hasPageData: hasPageData.value !== false },
))

async function decidePageData() {
  hasPageData.value = await hasPageDataTypes($cwa)
}

const menu = useTemplateRef('menu')
const hamburger = ref<{ $el?: HTMLElement }>()
const panelId = useId()

function toggleElement() {
  return hamburger.value?.$el
}

function closeToToggle() {
  if (!showMenu.value) {
    return
  }
  showMenu.value = false
  toggleElement()?.focus()
}

function closeOnFocusLeaving(event: FocusEvent) {
  const next = event.relatedTarget
  if (!showMenu.value || !(next instanceof Node)) {
    return
  }
  if (menu.value?.contains(next) || toggleElement()?.contains(next)) {
    return
  }
  showMenu.value = false
}

watch(showMenu, async (open) => {
  if (!open) {
    return
  }
  $cwa.auth.isAdmin.value && decidePageData()
  await nextTick()
  menu.value?.querySelector<HTMLElement>('a[href], button:not([data-testid="menu-close"])')?.focus()
})
onClickOutside(menu, () => {
  showMenu.value = false
}, { ignore: [`[aria-controls="${panelId}"]`] })

const signOutNow = useSignOut()

async function signOut() {
  if ($cwa.navigationDisabled) {
    return
  }
  await signOutNow()
}

watch(
  () => route.path,
  () => {
    showMenu.value = false
  },
)
</script>
