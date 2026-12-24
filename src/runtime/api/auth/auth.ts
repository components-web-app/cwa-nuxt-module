// The Auth service: sign-in, sign-out, the session check, roles and the auth events.
import type { CookieRef, NuxtApp } from 'nuxt/app'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { FetchError } from 'ofetch'
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { AuthStore, CwaAuthStoreInterface } from '../../storage/stores/auth/auth-store'
import { CwaUserRoles } from '../../storage/stores/auth/state'
import type { CwaUser } from '../../storage/stores/auth/state'
import type { CwaResourcesStoreInterface, ResourcesStore } from '../../storage/stores/resources/resources-store'
import type { CwaFetcherStoreInterface, FetcherStore } from '../../storage/stores/fetcher/fetcher-store'
import { useProcess } from '../../utils/process'
import type CwaFetch from '../fetcher/cwa-fetch'
import type Mercure from '../mercure/mercure'
import type Fetcher from '../fetcher/fetcher'
import { useNuxtApp, useRoute, useRouter } from '#imports'
import type Admin from '#cwa/admin/admin'
import type ApiDocumentation from '#cwa/api/api-documentation'
import { CwaEvents } from '#cwa/events/cwa-events'
import { CWA_EVENTS } from '#cwa/events/event-map'
import { afterHydration } from '#cwa/utils/after-hydration'

interface Credentials {
  username: string
  password: string
}

export const SSO_SIGN_IN_KEY = 'cwa_sso_sign_in'

export type CwaSignInMethod = 'password' | { provider: string, name: string }

export enum CwaAuthStatus {
  SIGNED_OUT = 0,
  LOADING = 1,
  SIGNED_IN = 2,
}

interface BaseTokenUserEvent {
  username: string
  token: string
}

interface ConfirmNewEmailEvent extends BaseTokenUserEvent {
  newEmail: string
}

interface ResetPasswordEvent extends BaseTokenUserEvent {
  username: string
  token: string
  passwords: {
    first: string
    second: string
  }
}

const SIGN_OUT_SETTLE_MS = 10_000
const SIGN_OUT_RETRY_DELAYS = [1000, 2000]
const SIGN_OUT_RETRY_STATUSES = [502, 503, 504]

export default class Auth {
  private loading: Ref<boolean>
  private readonly enrolment = ref(false)
  private hasCheckedMeEndpointForInit = false
  private sessionCheck?: { done: Promise<void>, controller: AbortController }
  private userRefresh?: Promise<unknown>
  private readonly sessionHolds = new Set<() => boolean>()
  private readonly _authStore: CwaAuthStoreInterface
  private readonly _resourcesStore: CwaResourcesStoreInterface
  private readonly _fetcherStore: CwaFetcherStoreInterface
  private readonly nuxtApp: NuxtApp

  public constructor(
    private readonly cwaFetch: CwaFetch,
    private readonly mercure: Mercure,
    private readonly fetcher: Fetcher,
    private readonly admin: Admin,
    private readonly apiDocumentation: ApiDocumentation,
    authStoreDefinition: AuthStore,
    resourcesStoreDefinition: ResourcesStore,
    fetcherStoreDefinition: FetcherStore,
    private readonly authCookie: CookieRef<string | null>,
    private readonly settleWrites: () => Promise<unknown> = () => Promise.resolve(),
    private readonly events: CwaEvents = cwaFetch?.events ?? new CwaEvents(CWA_EVENTS),
  ) {
    this.loading = ref(false)
    this._authStore = authStoreDefinition.useStore()
    this._resourcesStore = resourcesStoreDefinition.useStore()
    this._fetcherStore = fetcherStoreDefinition.useStore()
    this.nuxtApp = useNuxtApp()
    events.on('cwa:auth:session:unauthorized', () => {
      if (`${this.authCookie.value}` === '1') {
        this.sessionEnded()
      }
    })
    if (!useProcess().isServer) {
      afterHydration(this.nuxtApp, () => {
        if (this.authStore.data.sessionEnded) {
          this.authStore.data.sessionEnded = false
          this.sessionEnded()
        }
      })
    }
  }

  public async signIn(credentials: Credentials) {
    this.cancelSessionCheck()
    this.takeSsoSignIn()
    const result = await this.loginRequest(credentials)
    if (result instanceof FetchError) {
      return result
    }
    if (result?.twoFactor) {
      this.loading.value = false
      return result as { twoFactor: unknown }
    }
    return this.completeSignIn()
  }

  public async completeSignIn() {
    this.mercure.init(true)
    const method = this.takeSsoSignIn() ?? 'password'
    const user = await this.refreshUser()
    if (user && !(user instanceof FetchError)) {
      this.announce('cwa:auth:signed-in', { user, method })
    }
    return user
  }

  private takeSsoSignIn(): Exclude<CwaSignInMethod, 'password'> | undefined {
    if (useProcess().isServer) {
      return
    }
    try {
      const stored = sessionStorage.getItem(SSO_SIGN_IN_KEY)
      sessionStorage.removeItem(SSO_SIGN_IN_KEY)
      const { provider, name, at } = JSON.parse(stored!)
      return Date.now() - at < 600000 ? { provider, name } : undefined
    }
    catch {
      return undefined
    }
  }

  public async forgotPassword(username: string) {
    try {
      return await this.cwaFetch.fetch(`/password/reset/request/${encodeURIComponent(
        username,
      )}`, {
        method: 'POST',
        retry: 0,
      })
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public async resendVerifyEmail(username: string) {
    try {
      return await this.cwaFetch.fetch(`/resend-verify-email/${encodeURIComponent(
        username,
      )}`, {
        method: 'POST',
        retry: 0,
      })
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public async resendVerifyNewEmail(username: string) {
    try {
      return await this.cwaFetch.fetch(`/resend-verify-new-email/${encodeURIComponent(
        username,
      )}`, {
        method: 'POST',
        retry: 0,
      })
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public async confirmEmail(event: ConfirmNewEmailEvent) {
    try {
      return await this.cwaFetch.fetch(`/confirm-email/${encodeURIComponent(
        event.username,
      )}/${encodeURIComponent(
        event.newEmail,
      )}/${encodeURIComponent(
        event.token,
      )}`, {
        retry: 0,
      })
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public async verifyEmail(event: BaseTokenUserEvent) {
    try {
      return await this.cwaFetch.fetch(`/verify-email/${encodeURIComponent(
        event.username,
      )}/${encodeURIComponent(
        event.token,
      )}`, {
        retry: 0,
      })
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public async resetPassword(event: ResetPasswordEvent) {
    try {
      return await this.cwaFetch.fetch('/component/forms/password_reset/submit', {
        method: 'POST',
        body: {
          password_update: {
            username: event.username,
            plainNewPasswordConfirmationToken: event.token,
            plainPassword: event.passwords,
          },
        },
      })
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public async signOut() {
    this.cancelSessionCheck()
    this.loading.value = true
    const cancelledReads = this.fetcher.cancelReads()
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      await (this.cwaFetch.writesHeld || Promise.race([this.settleWrites().catch(() => {}), new Promise((resolve) => {
        timer = setTimeout(resolve, SIGN_OUT_SETTLE_MS)
      })]))
      clearTimeout(timer)
      for (const wait of [...SIGN_OUT_RETRY_DELAYS, undefined]) {
        try {
          const result = await this.cwaFetch.fetch('/logout', {
            method: 'POST',
          })
          await this.clearSession()
          return result
        }
        catch (error) {
          if (!(error instanceof FetchError)) {
            throw error
          }
          if (wait === undefined || !(error.statusCode === undefined || SIGN_OUT_RETRY_STATUSES.includes(error.statusCode))) {
            const route = this.routeOnScreen()
            if (cancelledReads && !route.meta.cwa?.admin) {
              this.fetcher.fetchRoute(route)
            }
            return error
          }
          await new Promise(resolve => setTimeout(resolve, wait))
        }
      }
    }
    finally {
      this.loading.value = false
    }
  }

  private routeOnScreen() {
    let route!: RouteLocationNormalizedLoaded
    this.nuxtApp.runWithContext(() => {
      route = useRoute()
    })
    return route
  }

  /** @internal */
  public async endSession() {
    this.cancelSessionCheck()
    await this.clearSession()
  }

  public async refreshUser({ hold = true }: { hold?: boolean } = {}) {
    this.cancelSessionCheck()
    this.loading.value = true
    try {
      const request = this.requestUser()
      this.userRefresh = request
      return await request
    }
    catch (error) {
      if (!(error instanceof FetchError)) {
        throw error
      }
      if (!this.keepsSession(error) && (error.statusCode !== 401 || !hold || ![...this.sessionHolds].some(held => held()))) {
        await this.clearSession()
      }
      return error
    }
    finally {
      this.loading.value = false
    }
  }

  public async init() {
    if (!this.sessionCheck && (!this.hasCheckedMeEndpointForInit || (this.signedIn.value && !this.user))) {
      const controller = new AbortController()
      const check = {
        controller,
        done: this.checkSession(controller.signal).finally(() => {
          if (this.sessionCheck === check) {
            this.sessionCheck = undefined
          }
        }),
      }
      this.sessionCheck = check
    }
    await this.sessionCheck?.done
    if (!this.user) {
      await this.userRefresh?.catch(() => undefined)
    }
  }

  private async checkSession(signal: AbortSignal) {
    try {
      await this.requestUser(signal)
    }
    catch (error) {
      if (signal.aborted) {
        return
      }
      if (!(error instanceof FetchError)) {
        throw error
      }
      if (!this.keepsSession(error)) {
        await this.clearSession(true)
      }
    }
  }

  private keepsSession(error: FetchError) {
    return !!this.user && error.statusCode === 403 && error.data?.reason === 'two_factor_enrolment_required'
  }

  private cancelSessionCheck() {
    if (!this.sessionCheck) {
      return
    }
    this.sessionCheck.controller.abort()
    this.sessionCheck = undefined
    this.hasCheckedMeEndpointForInit = false
  }

  private async requestUser(signal?: AbortSignal) {
    this.hasCheckedMeEndpointForInit = true
    const { headers, _data: user } = await this.cwaFetch.fetch.raw<CwaUser>('/me', { signal })
    const linkHeader = headers.get('link')
    if (linkHeader) {
      this.mercure.setMercureHubFromLinkHeader(linkHeader)
      this.apiDocumentation.setDocsPathFromLinkHeader(linkHeader)
    }

    this.authCookie.value = '1'
    this.authStore.data.user = user
    const method = this.takeSsoSignIn()
    if (method && user) {
      this.announce('cwa:auth:signed-in', { user, method })
    }
    return user
  }

  public get user() {
    return this.authStore.data.user
  }

  public get roles() {
    if (!this.user) {
      return
    }
    return this.user.roles
  }

  public get signedIn() {
    return computed(() => this.status.value === CwaAuthStatus.SIGNED_IN)
  }

  public hasRole(role: CwaUserRoles | string) {
    if (!this.roles) {
      return false
    }
    return this.roles.includes(role)
  }

  public get isAdmin() {
    return computed(() => this.hasRole(CwaUserRoles.CMS_ADMIN))
  }

  public get canEdit() {
    return computed(() => this.hasRole(CwaUserRoles.CMS_ADMIN) || this.hasRole(CwaUserRoles.CMS_EDITOR))
  }

  public get canPublish() {
    return computed(() => this.user?.canPublish !== false)
  }

  /** @internal */
  public get twoFactorEnrolmentRequired() {
    return this.enrolment.value
  }

  /** @internal */
  public set twoFactorEnrolmentRequired(required: boolean) {
    this.enrolment.value = required
  }

  /** @internal */
  public holdSession(hold: () => boolean) {
    this.sessionHolds.add(hold)
    return () => {
      this.sessionHolds.delete(hold)
    }
  }

  private announce(...args: ['cwa:auth:signed-in', { user: CwaUser, method: CwaSignInMethod }] | ['cwa:auth:signed-out']) {
    const [name, payload] = args
    this.events.tell(name, payload as never)
    const nuxtListeners = (this.nuxtApp.hooks as unknown as { _hooks?: Record<string, unknown[] | undefined> })._hooks?.[name]
    if (nuxtListeners?.length) {
      this.events.deprecated(`nuxtApp.hook('${name}')`, `useCwaEvents().on('${name}')`)
      new Promise(resolve => resolve((this.nuxtApp.callHook as (...hook: unknown[]) => unknown)(...args))).catch(error => console.error(error))
    }
  }

  private sessionEnded() {
    this.events.tell('cwa:auth:session:ended', undefined)
  }

  private async loginRequest(credentials: Credentials) {
    this.loading.value = true
    try {
      return await this.cwaFetch.fetch<{ twoFactor?: unknown } | undefined>('/login', {
        method: 'POST',
        body: credentials,
      })
    }
    catch (error) {
      this.loading.value = false
      if (!(error instanceof FetchError)) {
        throw error
      }
      return error
    }
  }

  public get status(): ComputedRef<CwaAuthStatus> {
    return computed(() => {
      if (this.loading.value) {
        return CwaAuthStatus.LOADING
      }

      return `${this.authCookie.value}` === '1' ? CwaAuthStatus.SIGNED_IN : CwaAuthStatus.SIGNED_OUT
    })
  }

  private async clearSession(keepPage = false) {
    const sessionEnded = `${this.authCookie.value}` === '1'
    this.authStore.data.user = undefined
    this.authCookie.value = '0'
    if (sessionEnded) {
      if (useProcess().isServer) {
        this.authStore.data.sessionEnded = true
      }
      else {
        this.announce('cwa:auth:signed-out')
        this.sessionEnded()
      }
    }
    this.admin.toggleEdit(false)

    const isProcessingMiddleware = () => {
      let processing = false
      this.nuxtApp.runWithContext(() => {
        try {
          if (useNuxtApp()._processingMiddleware) {
            processing = true
          }
        }
        catch {
          processing = true
        }
      })
      return processing
    }
    if (keepPage || isProcessingMiddleware()) {
      if (sessionEnded) {
        this.mercure.init(true)
      }
      return
    }
    this.mercure.init(true)
    this.resourcesStore.clearResources()
    this.fetcherStore.clearFetches()
    const route = this.routeOnScreen()
    if (route.meta.cwa?.admin) {
      this.nuxtApp.runWithContext(() => {
        const router = useRouter()
        router.replace('/')
      })
      return
    }
    await this.fetcher.fetchRoute(route)
  }

  private get authStore() {
    return this._authStore
  }

  private get resourcesStore() {
    return this._resourcesStore
  }

  private get fetcherStore() {
    return this._fetcherStore
  }
}
