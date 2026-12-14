import { createBrowserHintBus, type HintBus } from './bus'
import { createStorageGameStore, type GameStore } from './store'

export function browserGameStore(): GameStore {
  return createStorageGameStore(window.localStorage)
}

export function browserHintBus(): HintBus {
  return createBrowserHintBus()
}
