import { computeBestMoveProgress } from './ai'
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
// enkrat in ga ponovno uporabimo. Uničimo ga le ob prekinitvi zahteve, da iskanje,
// ki bi se še izvajalo, ne blokira naslednje poteze.
let sharedWorker: Worker | null = null
let nextRequestId = 1

const destroyWorker = (): void => {
  sharedWorker?.terminate()
  sharedWorker = null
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
  moveTimeMs: number
): AsyncGenerator<AiProgress, void, void> {
  const worker = getWorker()
  if (!worker) {
    // Rezervna pot: iskanje opravimo sinhrono na glavni niti (npr. jsdom/SSR).
    yield* computeBestMoveProgress(state, depth, moveTimeMs)
    return
  }

  const id = nextRequestId++
  const queue: AiProgress[] = []
  let status: 'pending' | 'done' | 'error' = 'pending'
  let errorMessage = ''
  let wake: (() => void) | null = null
  const settle = (): void => {
    wake?.()
    wake = null
  }

  worker.onmessage = (event: MessageEvent<AiWorkerResponse>) => {
    const message = event.data
    if (message.id !== id) return
    if (message.type === 'progress') {
      queue.push(message.progress)
      settle()
    } else if (message.type === 'done') {
      status = 'done'
      settle()
    } else {
      status = 'error'
      errorMessage = message.message
      settle()
    }
  }
  worker.onerror = (event: ErrorEvent) => {
    status = 'error'
    errorMessage = event.message || 'Napaka v AI workerju'
    settle()
  }

  worker.postMessage({ id, state, depth, moveTimeMs } satisfies AiWorkerRequest)

  let completed = false
  try {
    while (status === 'pending' || queue.length > 0) {
      const item = queue.shift()
      if (item) {
        yield item
        continue
      }
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
    if (status === 'error') throw new Error(errorMessage)
    completed = status === 'done'
  } finally {
    worker.onmessage = null
    worker.onerror = null
    // Prekinjena zahteva: worker še vedno računa in bi blokiral naslednjo potezo.
    if (!completed) destroyWorker()
  }
}

export { runAiRequest }
export type { AiWorkerRequest, AiWorkerResponse }
