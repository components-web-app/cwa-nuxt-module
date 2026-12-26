<!-- The kit's confirm dialog: title, lines, actions, an optional typed check, password or two-factor code, and work it waits for before closing. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import CwaUiButton from '../../ui/Button.vue'
import StateGlyph from './StateGlyph.vue'
import { dialogOpen, overlayOpen } from './open-motion'
import { moveFocus } from './move-focus'
import { fieldBox, fieldFill } from './field-looks'
import { typedCanStillMatch, typedMatches } from './confirm-typed'
import type { CwaConfirmChoice, CwaConfirmFactor, CwaConfirmLine, CwaConfirmPassword, CwaConfirmRefused, CwaConfirmTwoFactor, CwaConfirmTyped } from '#cwa/types/confirm'
import { canUsePasskeys } from '#cwa/api/auth/passkeys'
import type { ButtonTone } from './kit-looks'

const { title, description, list = [], lines = [], keep = 'Keep editing', extra, extraTone, alternative, alternativeTone, go, tone = 'danger', typed, password, blocked, work } = defineProps<{
  title: string
  description?: string
  list?: string[]
  lines?: CwaConfirmLine[]
  keep?: string
  extra?: string
  extraTone?: ButtonTone
  alternative?: string
  alternativeTone?: ButtonTone
  go?: string
  tone?: 'danger' | 'accent'
  typed?: CwaConfirmTyped
  password?: CwaConfirmPassword
  blocked?: Partial<Record<CwaConfirmChoice, string>>
  work?: (choice: CwaConfirmChoice) => Promise<unknown>
}>()

const emit = defineEmits<{ confirm: [choice: CwaConfirmChoice], cancel: [] }>()

const STILL_WORKING_MS = 3000

const open = ref(true)
const text = ref('')
const answered = ref(false)
const announcement = ref('')
const fieldId = useId()
const helperId = useId()
const passwordId = useId()
const passwordErrorId = useId()
const secret = ref('')
const opening: CwaConfirmRefused | undefined = typeof password?.error === 'string' ? { password: password.error } : password?.error
const passwordError = ref(opening?.password)
const codeId = useId()
const codeErrorId = useId()
const code = ref('')
const twoFactor = ref<CwaConfirmTwoFactor | undefined>(opening?.twoFactor ?? (password?.twoFactor?.methods.length ? password.twoFactor : undefined))
const codeError = ref(twoFactor.value?.message)
const checking = ref(false)
const working = ref<CwaConfirmChoice>()
const slow = ref(false)
let slowTimer: ReturnType<typeof setTimeout> | undefined
const asksPassword = !!password && password.given === undefined
const keepButton = useTemplateRef<InstanceType<typeof CwaUiButton>>('keepButton')
const extraButton = useTemplateRef<InstanceType<typeof CwaUiButton>>('extraButton')
const input = useTemplateRef<HTMLInputElement>('input')
const passwordInput = useTemplateRef<HTMLInputElement>('passwordInput')
const codeInput = useTemplateRef<HTMLInputElement>('codeInput')
const codeErrorText = useTemplateRef<HTMLElement>('codeErrorText')

const hasPassword = computed(() => !asksPassword || secret.value !== '')
const allowsRecovery = computed(() => !!twoFactor.value?.methods.includes('recovery'))
const offersPasskey = computed(() => !!password?.passkey && !!twoFactor.value?.methods.includes('passkey') && canUsePasskeys())
const codeLabel = computed(() => allowsRecovery.value ? 'Code from your authenticator app, or a recovery code' : 'Code from your authenticator app')

const multiple = computed(() => !!(extra || alternative))
const matches = computed(() => (!typed || typedMatches(text.value, typed.value)) && (!password || (hasPassword.value && (!twoFactor.value || code.value.trim() !== ''))))
const invalid = computed(() => !!typed && !matches.value && text.value.trim() !== '' && !typedCanStillMatch(text.value, typed.value))
watch(matches, (now) => {
  announcement.value = now ? `Matches. ${go} is on.` : `${go} is off.`
})

watch(secret, () => {
  passwordError.value = undefined
})

watch(code, () => {
  codeError.value = undefined
})

function close(choice: CwaConfirmChoice | 'cancel') {
  answered.value = true
  open.value = false
  secret.value = ''
  choice === 'cancel' ? emit('cancel') : emit('confirm', choice)
}

async function answer(choice: CwaConfirmChoice | 'cancel') {
  if (answered.value || working.value) {
    return
  }
  if (choice === 'cancel' || !work) {
    close(choice)
    return
  }
  working.value = choice
  slowTimer = setTimeout(() => {
    slow.value = true
  }, STILL_WORKING_MS)
  try {
    await work(choice)
  }
  finally {
    clearTimeout(slowTimer)
    close(choice)
  }
}

onBeforeUnmount(() => clearTimeout(slowTimer))

async function go_(factor?: CwaConfirmFactor) {
  if ((!factor && !matches.value) || checking.value) {
    return
  }
  if (!password) {
    answer('go')
    return
  }
  checking.value = true
  const sent = factor ?? (twoFactor.value ? code.value.trim() : undefined)
  const given = password.given ?? secret.value
  const refused = await (sent === undefined ? password.submit(given) : password.submit(given, sent)).finally(() => {
    checking.value = false
  })
  if (answered.value) {
    return
  }
  if (refused === undefined) {
    answer('go')
    return
  }
  const refusal = typeof refused === 'string' ? { password: refused } : refused
  if (refusal.twoFactor) {
    twoFactor.value = refusal.twoFactor.blocked ? { methods: [], blocked: true } : { methods: refusal.twoFactor.methods.length ? refusal.twoFactor.methods : twoFactor.value?.methods ?? [] }
    code.value = ''
    await nextTick()
    codeError.value = refusal.twoFactor.message
    if (twoFactor.value.blocked) {
      await nextTick()
      moveFocus(codeErrorText.value)
      return
    }
    codeInput.value?.focus()
    return
  }
  secret.value = ''
  await nextTick()
  passwordError.value = refusal.password
  passwordInput.value?.focus()
}

async function usePasskey() {
  if (!password?.passkey || checking.value) {
    return
  }
  if (!hasPassword.value) {
    passwordError.value = 'Enter your password first.'
    passwordInput.value?.focus()
    return
  }
  checking.value = true
  let credential: Record<string, unknown>
  try {
    credential = await password.passkey()
  }
  catch (error) {
    codeError.value = (error as Error).message
    return
  }
  finally {
    checking.value = false
  }
  await go_(credential)
}

function onOpenChange(next: boolean) {
  if (!next) {
    answer('cancel')
  }
}

async function onOpenAutoFocus(event: Event) {
  event.preventDefault()
  await nextTick()
  if (typed || password) {
    (input.value ?? passwordInput.value ?? codeInput.value)?.focus()
    return
  }
  const first = extraTone === 'danger' || blocked?.extra ? undefined : extraButton.value
  const element = (first ?? keepButton.value)?.$el as HTMLElement | undefined
  element?.focus()
}

function onEnter() {
  go_()
}
</script>

<template>
  <AlertDialogRoot
    :open="open"
    @update:open="onOpenChange"
  >
    <AlertDialogPortal>
      <AlertDialogOverlay
        data-testid="confirm-scrim"
        :class="['cwa:fixed cwa:inset-0 cwa:z-context cwa:bg-black/60', overlayOpen]"
        @click="answer('cancel')"
      />
      <AlertDialogContent
        data-testid="confirm"
        :class="[extra && alternative ? 'cwa:w-[min(40rem,calc(100vw-2rem))]' : multiple ? 'cwa:w-[min(32rem,calc(100vw-2rem))]' : 'cwa:w-[min(24rem,calc(100vw-2rem))]', dialogOpen]"
        class="cwa:admin-font cwa:fixed cwa:top-1/2 cwa:left-1/2 cwa:z-context cwa:-translate-x-1/2 cwa:-translate-y-1/2 cwa:bg-surface-menu cwa:p-5 cwa:text-control cwa:text-fg cwa:shadow-popover cwa:outline-none"
        @open-auto-focus="onOpenAutoFocus"
        @escape-key-down="answer('cancel')"
      >
        <AlertDialogTitle class="cwa:m-0 cwa:text-confirm cwa:text-fg">
          {{ title }}
        </AlertDialogTitle>
        <AlertDialogDescription
          as="div"
          class="cwa:mt-2 cwa:flex cwa:flex-col cwa:gap-2 cwa:text-fg-secondary"
        >
          <p
            v-if="description"
            class="cwa:m-0"
          >
            {{ description }}
          </p>
          <ul
            v-if="list.length"
            class="cwa:m-0 cwa:flex cwa:list-disc cwa:flex-col cwa:gap-2 cwa:ps-5"
          >
            <li
              v-for="item in list"
              :key="item"
            >
              {{ item }}
            </li>
          </ul>
          <p
            v-for="(line, index) in lines"
            :key="index"
            class="cwa:m-0"
            :class="{ 'cwa:font-semibold cwa:text-fg': line.emphasis === 'strong', 'cwa:text-fg-muted': line.emphasis === 'muted', 'cwa:font-semibold cwa:text-danger-fg': line.emphasis === 'danger' }"
            data-testid="confirm-line"
          >
            {{ line.text }}
          </p>
        </AlertDialogDescription>
        <div
          v-if="typed"
          class="cwa:mt-4"
        >
          <label
            :for="fieldId"
            class="cwa:block cwa:text-label cwa:text-fg"
          >Type the {{ typed.noun }}, “{{ typed.value.trim() }}”, to confirm</label>
          <div
            class="cwa:mt-1.5"
            :class="[fieldBox, fieldFill(invalid ? 'danger' : undefined, false)]"
          >
            <input
              :id="fieldId"
              ref="input"
              v-model="text"
              type="text"
              autocomplete="off"
              spellcheck="false"
              data-testid="confirm-typed"
              :aria-invalid="invalid ? 'true' : undefined"
              :aria-describedby="invalid ? helperId : undefined"
              class="cwa:h-full cwa:min-w-0 cwa:flex-1 cwa:appearance-none cwa:border-0 cwa:bg-transparent cwa:px-3 cwa:text-control cwa:text-inherit cwa:outline-none cwa:focus:ring-0 cwa:pointer-coarse:text-base"
              @keydown.enter.prevent="onEnter"
            >
          </div>
          <p
            v-if="invalid"
            :id="helperId"
            data-testid="confirm-helper"
            class="cwa:mt-2 cwa:mb-0 cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-helper cwa:text-danger-fg"
          >
            <StateGlyph
              kind="error"
              class="cwa:mt-0.5"
            />
            <span>That doesn't match. Type {{ typed.value.trim() }}.</span>
          </p>
          <span
            role="status"
            aria-live="polite"
            class="cwa:sr-only"
            data-testid="confirm-announcer"
          >{{ announcement }}</span>
        </div>
        <div
          v-if="asksPassword"
          class="cwa:mt-4"
        >
          <label
            :for="passwordId"
            class="cwa:block cwa:text-label cwa:text-fg"
          >Your current password</label>
          <div
            class="cwa:mt-1.5"
            :class="[fieldBox, fieldFill(passwordError ? 'danger' : undefined, false)]"
          >
            <input
              :id="passwordId"
              ref="passwordInput"
              v-model="secret"
              type="password"
              autocomplete="current-password"
              data-testid="confirm-password"
              :aria-invalid="passwordError ? 'true' : undefined"
              :aria-describedby="passwordError ? passwordErrorId : undefined"
              class="cwa:h-full cwa:min-w-0 cwa:flex-1 cwa:appearance-none cwa:border-0 cwa:bg-transparent cwa:px-3 cwa:text-control cwa:text-inherit cwa:outline-none cwa:focus:ring-0 cwa:pointer-coarse:text-base"
              @keydown.enter.prevent="onEnter"
            >
          </div>
          <p
            v-if="passwordError"
            :id="passwordErrorId"
            role="alert"
            data-testid="confirm-password-error"
            class="cwa:mt-2 cwa:mb-0 cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-helper cwa:text-danger-fg"
          >
            <StateGlyph
              kind="error"
              class="cwa:mt-0.5"
            />
            <span>{{ passwordError }}</span>
          </p>
        </div>
        <div
          v-if="password && twoFactor"
          class="cwa:mt-4"
          data-testid="confirm-two-factor"
        >
          <label
            v-if="!twoFactor.blocked"
            :for="codeId"
            class="cwa:block cwa:text-label cwa:text-fg"
          >{{ codeLabel }}</label>
          <div
            v-if="!twoFactor.blocked"
            class="cwa:mt-1.5"
            :class="[fieldBox, fieldFill(codeError ? 'danger' : undefined, false)]"
          >
            <input
              :id="codeId"
              ref="codeInput"
              v-model="code"
              type="text"
              autocomplete="one-time-code"
              :inputmode="allowsRecovery ? 'text' : 'numeric'"
              spellcheck="false"
              autocapitalize="off"
              data-testid="confirm-code"
              :aria-invalid="codeError ? 'true' : undefined"
              :aria-describedby="codeError ? codeErrorId : undefined"
              class="cwa:h-full cwa:min-w-0 cwa:flex-1 cwa:appearance-none cwa:border-0 cwa:bg-transparent cwa:px-3 cwa:text-control cwa:text-inherit cwa:outline-none cwa:focus:ring-0 cwa:pointer-coarse:text-base"
              @keydown.enter.prevent="onEnter"
            >
          </div>
          <p
            v-if="codeError"
            :id="codeErrorId"
            ref="codeErrorText"
            role="alert"
            data-testid="confirm-code-error"
            class="cwa:mt-2 cwa:mb-0 cwa:flex cwa:items-start cwa:gap-1.5 cwa:text-helper cwa:text-danger-fg"
          >
            <StateGlyph
              kind="error"
              class="cwa:mt-0.5"
            />
            <span>{{ codeError }}</span>
          </p>
          <CwaUiButton
            v-if="offersPasskey"
            label="Use a passkey"
            class="cwa:mt-3"
            :disabled="checking"
            data-testid="confirm-passkey"
            @click="usePasskey"
          />
        </div>
        <div
          class="cwa:mt-5 cwa:gap-actions"
          :class="!go ? 'cwa:flex cwa:justify-end' : multiple ? 'cwa:flex cwa:flex-wrap cwa:items-center' : 'cwa:grid cwa:grid-cols-2 cwa:sm:flex cwa:sm:flex-wrap cwa:sm:justify-end'"
        >
          <CwaUiButton
            ref="keepButton"
            :label="keep"
            data-testid="confirm-keep"
            @click="answer('cancel')"
          />
          <div
            v-if="go"
            :class="multiple ? 'cwa:ms-auto cwa:flex cwa:flex-wrap cwa:justify-end cwa:gap-actions' : 'cwa:contents'"
          >
            <CwaUiButton
              v-if="extra"
              ref="extraButton"
              :label="extra"
              :tone="extraTone"
              :disabled="!!blocked?.extra || (!!working && working !== 'extra')"
              :loading="working === 'extra'"
              :disabled-reason="blocked?.extra"
              data-testid="confirm-extra"
              @click="answer('extra')"
            />
            <CwaUiButton
              v-if="alternative"
              :label="alternative"
              :tone="alternativeTone"
              :disabled="!!blocked?.alternative || (!!working && working !== 'alternative')"
              :loading="working === 'alternative'"
              :disabled-reason="blocked?.alternative"
              data-testid="confirm-alternative"
              @click="answer('alternative')"
            />
            <CwaUiButton
              :label="go"
              variant="solid"
              :tone="tone"
              :disabled="!matches || !!blocked?.go || (!!working && working !== 'go')"
              :loading="checking || working === 'go'"
              :disabled-reason="blocked?.go ?? (typed ? `Type the ${typed.noun} in the field above to turn this on.` : password && !hasPassword ? 'Enter your password first.' : password && twoFactor?.blocked ? codeError : password ? 'Enter the code first.' : undefined)"
              data-testid="confirm-go"
              @click="go_()"
            />
          </div>
        </div>
        <p
          v-if="work"
          role="status"
          data-testid="confirm-working"
          class="cwa:mb-0 cwa:text-helper cwa:text-fg-muted"
          :class="slow ? 'cwa:mt-3' : 'cwa:mt-0'"
        >
          {{ slow ? 'Still working…' : '' }}
        </p>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
