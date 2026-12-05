import { computeBestMoveProgress } from './ai'
import type { AiProgress, GameState } from '../types/chess'

/** Zahteva za izračun AI poteze, poslana v worker. */
export interface AiWorkerRequest {
  id: number
  state: GameState
  depth: number
  moveTimeMs: number
}

/** Odgovor workerja: napredek, zaključek ali napaka. */
export type AiWorkerResponse =
  | { id: number; type: 'progress'; progress: AiProgress }
  | { id: number; type: 'done' }
  | { id: number; type: 'error'; message: string }

/**
 * Logika znotraj workerja: požene generator iskanja in vsak izid pošlje nazaj prek
 * `post`. Ločena od `self.onmessage`, da jo je mogoče testirati brez pravega workerja.
 */
export async function runAiRequest(
  request: AiWorkerRequest,
  post: (message: AiWorkerResponse) => void
): Promise<void> {
  try {
    for await (const progress of computeBestMoveProgress(request.state, request.depth, request.moveTimeMs)) {
      post({ id: request.id, type: 'progress', progress })
    }
    post({ id: request.id, type: 'done' })
  } catch (err) {
    post({ id: request.id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
