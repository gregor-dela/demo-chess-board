import type { MoveHint } from './moves'

export interface HintChannel {
  postMessage(data: unknown): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  close(): void
}

export interface HintBus {
  publish(hint: MoveHint): void
  subscribe(listener: (hint: MoveHint) => void): () => void
  close(): void
}

function isHint(data: unknown): data is MoveHint {
  if (!data || typeof data !== 'object') return false
  const hint = data as Partial<MoveHint>
  return typeof hint.gameId === 'string'
    && typeof hint.revision === 'number'
    && typeof hint.submittedAt === 'number'
}

export function createMemoryHintBus(): HintBus {
  const listeners = new Set<(hint: MoveHint) => void>()
  let closed = false
  return {
    publish(hint) {
      if (closed) return
      listeners.forEach((listener) => listener(hint))
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    close() {
      closed = true
      listeners.clear()
    },
  }
}

export function createChannelHintBus(connect: () => HintChannel | null): HintBus {
  const channel = connect()
  const listeners = new Set<(hint: MoveHint) => void>()
  let closed = false
  const onMessage = (event: { data: unknown }) => {
    const hint = event.data
    if (closed || !isHint(hint)) return
    listeners.forEach((listener) => listener(hint))
  }
  channel?.addEventListener('message', onMessage)
  return {
    publish(hint) {
      if (closed) return
      channel?.postMessage(hint)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    close() {
      closed = true
      listeners.clear()
      channel?.removeEventListener('message', onMessage)
      channel?.close()
    },
  }
}

export function createBrowserHintBus(): HintBus {
  return createChannelHintBus(() => {
    if (typeof globalThis.BroadcastChannel !== 'function') return null
    return new BroadcastChannel('spectator-moves')
  })
}
