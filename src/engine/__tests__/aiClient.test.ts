import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialGameState } from '../../hooks/gameReducer'
import type { AiProgress, GameState } from '../../types/chess'

const mocks = vi.hoisted(() => ({
  computeBestMoveProgress: vi.fn(),
  resetTranspositionTable: vi.fn(),
}))

vi.mock('../ai', () => ({
  computeBestMoveProgress: mocks.computeBestMoveProgress,
  resetTranspositionTable: mocks.resetTranspositionTable,
}))

/** Lažen Worker, ki omogoča ročno proženje sporočil in opazovanje uničenja. */
class FakeWorker {
  static instances: FakeWorker[] = []
  posted: Array<{ id: number }> = []
  terminated = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null

  constructor() {
    FakeWorker.instances.push(this)
  }

  postMessage(message: unknown): void {
    this.posted.push(message as { id: number })
  }

  terminate(): void {
    this.terminated = true
  }
}

const progress = (depth: number, bestMove: AiProgress['bestMove']): AiProgress => ({
  source: 'search',
  depth,
  maxDepth: 6,
  scoreCp: 0,
  pv: bestMove ? [bestMove] : [],
  elapsedMs: depth,
  timeBudgetMs: 5000,
  bestMove,
})

const state = (): GameState => ({
  ...initialGameState,
  mode: 'pvai',
  currentPlayer: 'black',
  aiSettings: { aiPlays: 'black', depth: 6, moveTimeMs: 5000 },
})

/** Async-iterabilno, ki ob prvem klicu zavrne z danim razlogom (brez generatorja). */
const failingProgress = (reason: unknown = new Error('boom')): AsyncIterable<AiProgress> => ({
  [Symbol.asyncIterator]: (): AsyncIterator<AiProgress> => ({
    next: () => Promise.reject(reason),
  }),
})

const useFakeWorker = (): void => {
  const g = globalThis as unknown as { Worker: typeof Worker }
  g.Worker = FakeWorker as unknown as typeof Worker
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  vi.resetModules()
  mocks.computeBestMoveProgress.mockReset()
  mocks.resetTranspositionTable.mockReset()
  FakeWorker.instances = []
})

afterEach(() => {
  delete (globalThis as unknown as { Worker?: unknown }).Worker
})

describe('computeBestMoveProgressAsync (iskanje zunaj glavne niti)', () => {
  it('brez Workerja se vrne na sinhrono iskanje na glavni niti', async () => {
    const p1 = progress(1, { from: 'e7', to: 'e5' })
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield p1
    })
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const out: AiProgress[] = []
    for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) out.push(p)

    expect(out).toEqual([p1])
    expect(mocks.computeBestMoveProgress).toHaveBeenCalledTimes(1)
  })

  it('z Workerjem izvede iskanje zunaj glavne niti, posreduje napredek in worker ponovno uporabi', async () => {
    useFakeWorker()
    const p1 = progress(1, { from: 'e7', to: 'e5' })
    const p2 = progress(2, { from: 'e7', to: 'e5' })
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield p1
    })
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const out: AiProgress[] = []
    const consumer = (async () => {
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) out.push(p)
    })()

    await tick()
    const worker = FakeWorker.instances.at(-1)!
    expect(worker.posted).toHaveLength(1)
    expect(mocks.computeBestMoveProgress).not.toHaveBeenCalled()

    const { id } = worker.posted[0]
    // Tuje sporočilo (drug id) se ignorira.
    worker.onmessage?.({ data: { id: id + 99, type: 'progress', progress: p2 } })
    worker.onmessage?.({ data: { id, type: 'progress', progress: p1 } })
    worker.onmessage?.({ data: { id, type: 'progress', progress: p2 } })
    worker.onmessage?.({ data: { id, type: 'done' } })
    await consumer

    expect(out).toEqual([p1, p2])
    expect(worker.terminated).toBe(false)

    // Druga zahteva ponovno uporabi isti (topel) worker.
    const out2: AiProgress[] = []
    const consumer2 = (async () => {
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) out2.push(p)
    })()
    await tick()
    expect(FakeWorker.instances).toHaveLength(1)

    const { id: id2 } = worker.posted[1]
    worker.onmessage?.({ data: { id: id2, type: 'progress', progress: p2 } })
    worker.onmessage?.({ data: { id: id2, type: 'done' } })
    await consumer2

    expect(out2).toEqual([p2])
  })

  it('ob sporočilu error vrže napako in uniči worker', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const consumer = (async () => {
      const out: AiProgress[] = []
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) out.push(p)
      return out
    })()
    await tick()
    const worker = FakeWorker.instances.at(-1)!
    const { id } = worker.posted[0]
    worker.onmessage?.({ data: { id, type: 'error', message: 'boom' } })

    await expect(consumer).rejects.toThrow('boom')
    expect(worker.terminated).toBe(true)
  })

  it('ob napaki workerja (onerror) vrže napako', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const consumer = (async () => {
      const out: AiProgress[] = []
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) out.push(p)
      return out
    })()
    await tick()
    const worker = FakeWorker.instances.at(-1)!
    worker.onerror?.({ message: '' })

    await expect(consumer).rejects.toThrow('Napaka v AI workerju')
    expect(worker.terminated).toBe(true)
  })

  it('ob prekinitvi potrošnika (break) uniči worker, da ne blokira naslednje poteze', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const gen = computeBestMoveProgressAsync(state(), 6, 5000)
    const next = gen.next()
    await tick()
    const worker = FakeWorker.instances.at(-1)!
    const { id } = worker.posted[0]
    worker.onmessage?.({ data: { id, type: 'progress', progress: progress(1, { from: 'e7', to: 'e5' }) } })
    await next

    await gen.return(undefined)
    expect(worker.terminated).toBe(true)
  })

  it('abort wakes a silent request before the first response and isolates a replacement worker', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const controller = new AbortController()
    const out1: AiProgress[] = []
    const consumer1 = (async () => {
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000, controller.signal)) {
        out1.push(p)
      }
    })()

    await tick()
    const worker1 = FakeWorker.instances[0]
    expect(worker1.posted).toHaveLength(1)
    expect(worker1.terminated).toBe(false)

    // Abort while worker1 is completely silent
    controller.abort()
    await consumer1

    expect(worker1.terminated).toBe(true)
    expect(worker1.onmessage).toBeNull()
    expect(out1).toEqual([])

    // Replacement request gets a fresh worker and receives only its own messages
    const p2 = progress(1, { from: 'c7', to: 'c5' })
    const out2: AiProgress[] = []
    const consumer2 = (async () => {
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) {
        out2.push(p)
      }
    })()

    await tick()
    expect(FakeWorker.instances).toHaveLength(2)
    const worker2 = FakeWorker.instances[1]
    const { id: id2 } = worker2.posted[0]
    // Stale message from old worker does nothing
    worker1.onmessage?.({ data: { id: worker1.posted[0].id, type: 'progress', progress: progress(1, { from: 'e7', to: 'e5' }) } })
    worker2.onmessage?.({ data: { id: id2, type: 'progress', progress: p2 } })
    worker2.onmessage?.({ data: { id: id2, type: 'done' } })
    await consumer2

    expect(out2).toEqual([p2])
    expect(worker2.terminated).toBe(false)
  })

  it('abort wakes a request between depths and drops queued messages', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const controller = new AbortController()
    const p1 = progress(1, { from: 'e7', to: 'e5' })
    const gen = computeBestMoveProgressAsync(state(), 6, 5000, controller.signal)
    const firstPromise = gen.next()
    await tick()
    const worker = FakeWorker.instances[0]
    const { id } = worker.posted[0]
    worker.onmessage?.({ data: { id, type: 'progress', progress: p1 } })

    const first = await firstPromise
    expect(first).toEqual({ done: false, value: p1 })

    const secondPromise = gen.next()
    controller.abort()
    const second = await secondPromise
    expect(second.done).toBe(true)
    expect(worker.terminated).toBe(true)
  })

  it('resetAIClient disposes an idle warm worker and clears the fallback table', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync, resetAIClient } = await import('../aiClient')

    const p1 = progress(1, { from: 'e7', to: 'e5' })
    const out: AiProgress[] = []
    const consumer = (async () => {
      for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) {
        out.push(p)
      }
    })()
    await tick()
    const worker = FakeWorker.instances[0]
    const { id } = worker.posted[0]
    worker.onmessage?.({ data: { id, type: 'progress', progress: p1 } })
    worker.onmessage?.({ data: { id, type: 'done' } })
    await consumer

    expect(worker.terminated).toBe(false)
    resetAIClient()
    expect(worker.terminated).toBe(true)
    expect(mocks.resetTranspositionTable).toHaveBeenCalledTimes(1)
  })

  it('postMessage failure cleans up and terminates the worker', async () => {
    useFakeWorker()
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const originalPost = FakeWorker.prototype.postMessage
    FakeWorker.prototype.postMessage = () => {
      throw new Error('clone failed')
    }
    try {
      const out: AiProgress[] = []
      const consumer = (async () => {
        for await (const p of computeBestMoveProgressAsync(state(), 6, 5000)) {
          out.push(p)
        }
      })()
      await expect(consumer).rejects.toThrow('clone failed')
      expect(FakeWorker.instances[0].terminated).toBe(true)
    } finally {
      FakeWorker.prototype.postMessage = originalPost
    }
  })

  it('no-Worker fallback stops when AbortSignal aborts and skips when already aborted', async () => {
    const p1 = progress(1, { from: 'e7', to: 'e5' })
    const p2 = progress(2, { from: 'e7', to: 'e5' })
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield p1
      yield p2
    })
    const { computeBestMoveProgressAsync } = await import('../aiClient')

    const preAborted = new AbortController()
    preAborted.abort()
    const skipped: AiProgress[] = []
    for await (const p of computeBestMoveProgressAsync(state(), 6, 5000, preAborted.signal)) {
      skipped.push(p)
    }
    expect(skipped).toEqual([])
    expect(mocks.computeBestMoveProgress).not.toHaveBeenCalled()

    const midAbort = new AbortController()
    const partial: AiProgress[] = []
    for await (const p of computeBestMoveProgressAsync(state(), 6, 5000, midAbort.signal)) {
      partial.push(p)
      midAbort.abort()
    }
    expect(partial).toEqual([p1])
  })
})

describe('runAiRequest (logika znotraj workerja)', () => {
  it('posreduje vsak napredek in nato done', async () => {
    const p1 = progress(1, { from: 'e7', to: 'e5' })
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield p1
    })
    const { runAiRequest } = await import('../aiProtocol')
    const posted: unknown[] = []
    await runAiRequest({ id: 7, state: state(), depth: 6, moveTimeMs: 5000 }, (m) => posted.push(m))

    expect(posted).toEqual([
      { id: 7, type: 'progress', progress: p1 },
      { id: 7, type: 'done' },
    ])
  })

  it('ob napaki iskanja pošlje error', async () => {
    mocks.computeBestMoveProgress.mockImplementation(() => failingProgress())
    const { runAiRequest } = await import('../aiProtocol')
    const posted: unknown[] = []
    await runAiRequest({ id: 8, state: state(), depth: 6, moveTimeMs: 5000 }, (m) => posted.push(m))

    expect(posted).toEqual([{ id: 8, type: 'error', message: 'boom' }])
  })

  it('ob napaki, ki ni Error, pošlje njen niz', async () => {
    mocks.computeBestMoveProgress.mockImplementation(() => failingProgress('boom-string'))
    const { runAiRequest } = await import('../aiProtocol')
    const posted: unknown[] = []
    await runAiRequest({ id: 9, state: state(), depth: 6, moveTimeMs: 5000 }, (m) => posted.push(m))

    expect(posted).toEqual([{ id: 9, type: 'error', message: 'boom-string' }])
  })
})
