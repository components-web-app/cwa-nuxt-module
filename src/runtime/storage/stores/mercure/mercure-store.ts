// The Mercure Pinia store, defined per Cwa store name.
import {
  defineStore,
} from 'pinia'
import type {
  CwaPiniaStoreDefinitionInterface,
  CwaPiniaStoreInterface,
  CwaStore,
} from '../cwa-store-types'
import type { CwaMercureStateInterface } from './state'
import CwaMercureState from './state'

export type CwaMercureInterface = CwaMercureStateInterface
export type CwaMercureStoreDefinitionInterface = CwaPiniaStoreDefinitionInterface<`${string}.mercure`, CwaMercureInterface>
export type CwaMercureStoreInterface = CwaPiniaStoreInterface<`${string}.mercure`, CwaMercureInterface>

export class MercureStore implements CwaStore {
  private readonly storeDefinition: CwaMercureStoreDefinitionInterface

  constructor(storeName: string) {
    this.storeDefinition = defineStore(`${storeName}.mercure`, () => {
      const mercureState = CwaMercureState()
      return {
        ...mercureState,
      }
    })
  }

  public useStore(): CwaMercureStoreInterface {
    return this.storeDefinition()
  }
}
