import { createBrowserHintBus, createChannelHintBus, createMemoryHintBus, type HintChannel } from '../bus'
import type { MoveHint } from '../moves'

const hint: MoveHint = { gameId: 'abcd1234', revision: 1, submittedAt: 10 }

function pairedChannels(): { a: HintChannel; b: HintChannel } {
  const listenersA = new Set<(event: { data: unknown }) => void>()
  const listenersB = new Set<(event: { data: unknown }) => void>()
  return {
    a: {
      postMessage: (data) => listenersB.forEach((listener) => listener({ data })),
      addEventListener: (_type, listener) => { listenersA.add(listener) },
      removeEventListener: (_type, listener) => { listenersA.delete(listener) },
      close: () => { listenersA.clear() },
    },
    b: {
      postMessage: (data) => listenersA.forEach((listener) => listener({ data })),
      addEventListener: (_type, listener) => { listenersB.add(listener) },
      removeEventListener: (_type, listener) => { listenersB.delete(listener) },
      close: () => { listenersB.clear() },
    },
  }
}

describe('hint bus', () => {
  it('delivers a hint to subscribers until they unsubscribe or the bus closes', () => {
    const bus = createMemoryHintBus()
    const seen: MoveHint[] = []
    const unsubscribe = bus.subscribe((next) => seen.push(next))
    bus.publish(hint)
    unsubscribe()
    bus.publish(hint)
    bus.close()
    bus.publish(hint)
    expect(seen).toEqual([hint])
  })

  it('forwards a channel message to the other side and ignores a malformed payload', () => {
    const { a, b } = pairedChannels()
    const left = createChannelHintBus(() => a)
    const right = createChannelHintBus(() => b)
    const seen: MoveHint[] = []
    right.subscribe((next) => seen.push(next))
    left.publish(hint)
    a.postMessage('nope')
    a.postMessage({ gameId: 1 })
    expect(seen).toEqual([hint])
    left.close()
    left.publish(hint)
    expect(seen).toEqual([hint])
  })

  it('does nothing when no channel is available', () => {
    const bus = createChannelHintBus(() => null)
    const seen: MoveHint[] = []
    const unsubscribe = bus.subscribe((next) => seen.push(next))
    bus.publish(hint)
    unsubscribe()
    bus.close()
    expect(seen).toEqual([])
  })

  it('uses BroadcastChannel when the runtime provides it', () => {
    class FakeChannel implements HintChannel {
      static readonly groups = new Map<string, Set<FakeChannel>>()
      private readonly listeners = new Set<(event: { data: unknown }) => void>()

      constructor(private readonly name: string) {
        const group = FakeChannel.groups.get(name) ?? new Set<FakeChannel>()
        group.add(this)
        FakeChannel.groups.set(name, group)
      }

      postMessage(data: unknown): void {
        for (const other of FakeChannel.groups.get(this.name) ?? []) {
          if (other === this) continue
          other.listeners.forEach((listener) => listener({ data }))
        }
      }

      addEventListener(_type: 'message', listener: (event: { data: unknown }) => void): void {
        this.listeners.add(listener)
      }

      removeEventListener(_type: 'message', listener: (event: { data: unknown }) => void): void {
        this.listeners.delete(listener)
      }

      close(): void {
        FakeChannel.groups.get(this.name)?.delete(this)
        this.listeners.clear()
      }
    }

    const previous = globalThis.BroadcastChannel
    vi.stubGlobal('BroadcastChannel', FakeChannel)
    try {
      const left = createBrowserHintBus()
      const right = createBrowserHintBus()
      const seen: MoveHint[] = []
      right.subscribe((next) => seen.push(next))
      left.publish(hint)
      expect(seen).toEqual([hint])
      left.close()
      right.close()
    } finally {
      if (previous) vi.stubGlobal('BroadcastChannel', previous)
      else vi.unstubAllGlobals()
    }
  })

  it('falls back when BroadcastChannel is missing', () => {
    const previous = globalThis.BroadcastChannel
    vi.stubGlobal('BroadcastChannel', undefined)
    try {
      const bus = createBrowserHintBus()
      const seen: MoveHint[] = []
      bus.subscribe((next) => seen.push(next))
      bus.publish(hint)
      expect(seen).toEqual([])
      bus.close()
    } finally {
      if (previous) vi.stubGlobal('BroadcastChannel', previous)
      else vi.unstubAllGlobals()
    }
  })
})
