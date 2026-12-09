import type { InjectionKey, VNode } from 'vue'

export interface SignInCard {
  header: () => VNode[] | undefined
}

export const signInCardKey: InjectionKey<SignInCard> = Symbol('cwaSignInCard')
