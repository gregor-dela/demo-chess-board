import { computeBestMoveProgress, resetTranspositionTable } from './ai'
import { runAiRequest, type AiWorkerRequest, type AiWorkerResponse } from './aiProtocol'
import type { AiProgress, GameState } from '../types/chess'

/**
 * Iskanje AI poteze zunaj glavne niti.
 *
 * Iskalnik je popolnoma sinhron in pri večjih globinah zasede glavno nit za več
 * sekund. Takrat brskalnik ne more obdelati uporabniških klicev, zato premove med
 * razmišljanjem AI ni mogoče nastaviti. Ko je Web Worker na voljo, iskanje teče v
 * njem, glavna nit pa ostane prosta. Brez Workerja (npr. v jsdom testih) se vrne na
 * sinhrono iskanje na glavni niti.
 */

// Worker je dragocen: med potezami hrani transpozicijsko tabelo, zato ga ustvarimo
// enkrat in ga ponovno uporabimo. Uničimo ga le ob prekinitvi zahteve ali eksplicitnem
// ponastavljanju predpomnilnika, da iskanje ne blokira naslednje poteze.
let sharedWorker: Worker | null = null
let activeRequestId: number | null = null
let nextRequestId = 1

const destroyWorker = (target?: Worker | null): void => {
  const worker = target ?? sharedWorker
  if (!worker) return
  worker.onmessage = null
  worker.onerror = null
  worker.terminate()
  if (sharedWorker === worker) {
    sharedWorker = null
    activeRequestId = null
  }
}

/** Uniči deljeni worker (tudi v mirovanju) in počisti nadomestno tabelo na glavni niti. */
export function resetAIClient(): void {
  destroyWorker()
  resetTranspositionTable()
}

const getWorker = (): Worker | null => {
  if (typeof Worker === 'undefined') return null
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' })
  }
  return sharedWorker
}

export async function* computeBestMoveProgressAsync(
  state: GameState,
  depth: number,
  moveTimeMs: number,
  signal?: AbortSignal
): AsyncGenerator<AiProgress, void, void> {
  if (signal?.aborted) return

  const worker = getWorker()
  if (!worker) {
    // Rezervna pot: iskanje opravimo sinhrono na glavni niti (npr. jsdom/SSR).
    for await (const progress of computeBestMoveProgress(state, depth, moveTimeMs, { signal })) {
      if (signal?.aborted) return
      yield progress
    }
    return
  }

  const id = nextRequestId++
  activeRequestId = id
  const queue: AiProgress[] = []
  const runState: { status: 'pending' | 'done' | 'error' | 'aborted'; errorMessage: string } = {
    status: 'pending',
    errorMessage: '',
  }
  let wake: (() => void) | null = null
  let cleanedUp = false

  const settle = (): void => {
    wake?.()
    wake = null
  }

  const cleanup = (terminateWorker: boolean): void => {
    if (cleanedUp) return
    cleanedUp = true
    signal?.removeEventListener('abort', onAbort)
    if (activeRequestId === id) {
      worker.onmessage = null
      worker.onerror = null
      activeRequestId = null
    }
    if (terminateWorker) {
      destroyWorker(worker)
    }
  }

  const onAbort = (): void => {
    runState.status = 'aborted'
    queue.length = 0
    cleanup(true)
    settle()
  }

  signal?.addEventListener('abort', onAbort, { once: true })

  worker.onmessage = (event: MessageEvent<AiWorkerResponse>) => {
    if (runState.status === 'aborted' || activeRequestId !== id) return
    const message = event.data
    if (message.id !== id) return
    if (message.type === 'progress') {
      queue.push(message.progress)
      settle()
    } else if (message.type === 'done') {
      runState.status = 'done'
      settle()
    } else {
      runState.status = 'error'
      runState.errorMessage = message.message
      settle()
    }
  }
  worker.onerror = (event: ErrorEvent) => {
    if (runState.status === 'aborted' || activeRequestId !== id) return
    runState.status = 'error'
    runState.errorMessage = event.message || 'Napaka v AI workerju'
    settle()
  }

  let completed = false
  try {
    worker.postMessage({ id, state, depth, moveTimeMs } satisfies AiWorkerRequest)

    while (runState.status === 'pending' || queue.length > 0) {
      if (runState.status === 'aborted' || signal?.aborted) return
      const item = queue.shift()
      if (item) {
        yield item
        continue
      }
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
    if (runState.status === 'aborted' || signal?.aborted) return
    if (runState.status === 'error') throw new Error(runState.errorMessage)
    completed = runState.status === 'done'
  } finally {
    // Prekinjena ali spodletela zahteva: uničimo samo svoj worker, toplega ob uspehu ohranimo.
    cleanup(!completed)
  }
}

export { runAiRequest }
export type { AiWorkerRequest, AiWorkerResponse }
