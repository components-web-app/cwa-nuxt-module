// The injection key that tells an auth card it sits inside CwaSignIn and gives it the header slot.
import type { InjectionKey, VNode } from 'vue'

export interface SignInCard {
  header: () => VNode[] | undefined
}

export const signInCardKey: InjectionKey<SignInCard> = Symbol('cwaSignInCard')
