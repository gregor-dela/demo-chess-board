import type { Square } from '../types/chess'

export interface SearchTraceEvent {
  ply: number
  depth: number
  enPassant: Square | null
  alpha: number
  beta: number
  isNullMove: boolean
  moveIndex?: number
}

export interface SearchLimits {
  deadline: number
  now: () => number
  signal?: AbortSignal
  onNode?: (event: SearchTraceEvent) => void
  disableLmr?: boolean
}

export class SearchInterruptedError extends Error {
  readonly reason: 'timeout' | 'abort'

  constructor(reason: 'timeout' | 'abort') {
    super(reason === 'abort' ? 'Search aborted' : 'Search time limit reached')
    this.name = 'SearchInterruptedError'
    this.reason = reason
  }
}

export function isSearchInterruptedError(err: unknown): err is SearchInterruptedError {
  return err instanceof SearchInterruptedError
}

export function monotonicNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

export function checkLimits(limits?: SearchLimits): void {
  if (!limits) return
  if (limits.signal?.aborted) {
    throw new SearchInterruptedError('abort')
  }
  if (limits.now() >= limits.deadline) {
    throw new SearchInterruptedError('timeout')
  }
}
