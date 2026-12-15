// The API documentation Pinia store, defined per Cwa store name.
import {
  defineStore,
} from 'pinia'
import type {
  CwaPiniaStoreDefinitionInterface,
  CwaPiniaStoreInterface,
  CwaStore,
} from '../cwa-store-types'
import type { CwaApiDocumentationStateInterface } from './state'
import CwaApiDocumentationState from './state'

export type CwaApiDocumentationInterface = CwaApiDocumentationStateInterface
export type CwaApiDocumentationStoreDefinitionInterface = CwaPiniaStoreDefinitionInterface<`${string}.apiDocumentation`, CwaApiDocumentationInterface>
export type CwaApiDocumentationStoreInterface = CwaPiniaStoreInterface<`${string}.apiDocumentation`, CwaApiDocumentationInterface>

export class ApiDocumentationStore implements CwaStore {
  private readonly storeDefinition: CwaApiDocumentationStoreDefinitionInterface

  constructor(storeName: string) {
    this.storeDefinition = defineStore(`${storeName}.apiDocumentation`, (): CwaApiDocumentationInterface => {
      const apiDocumentationState = CwaApiDocumentationState()
      return {
        ...apiDocumentationState,
      }
    })
  }

  public useStore(): CwaApiDocumentationStoreInterface {
    return this.storeDefinition()
  }
}
