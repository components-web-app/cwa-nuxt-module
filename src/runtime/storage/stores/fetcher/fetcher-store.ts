// The fetcher Pinia store, combining its state, getters and actions.
import {
  defineStore,
} from 'pinia'
import type {
  CwaPiniaStoreDefinitionInterface,
  CwaPiniaStoreInterface,
  CwaStore,
} from '../cwa-store-types'
import type { CwaFetcherActionsInterface } from './actions'
import type { CwaFetcherStateInterface } from './state'
import type { CwaFetcherGettersInterface } from './getters'
import CwaFetcherActions from './actions'
import CwaFetcherState from './state'
import CwaFetcherGetters from './getters'

export interface CwaFetcherInterface extends CwaFetcherStateInterface, CwaFetcherActionsInterface, CwaFetcherGettersInterface {}
export type CwaFetcherStoreDefinitionInterface = CwaPiniaStoreDefinitionInterface<`${string}.fetcher`, CwaFetcherInterface>
export type CwaFetcherStoreInterface = CwaPiniaStoreInterface<`${string}.fetcher`, CwaFetcherInterface>

export class FetcherStore implements CwaStore {
  private readonly storeDefinition: CwaFetcherStoreDefinitionInterface

  constructor(storeName: string) {
    this.storeDefinition = defineStore(`${storeName}.fetcher`, (): CwaFetcherInterface => {
      const fetcherState = CwaFetcherState()
      const getters = CwaFetcherGetters(fetcherState)
      return {
        ...fetcherState,
        ...getters,
        ...CwaFetcherActions(fetcherState, getters),
      }
    })
  }

  public useStore(): CwaFetcherStoreInterface {
    return this.storeDefinition()
  }
}
