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

export interface SearchStats {
  nodes: number
  qNodes: number
  evaluations: number
  orderingApplications: number
  searchedApplications: number
  ttPositionHits: number
  ttScoreReuses: number
  ttCutoffs: number
  ttOrderingOnly: number
}

export function createSearchStats(): SearchStats {
  return {
    nodes: 0,
    qNodes: 0,
    evaluations: 0,
    orderingApplications: 0,
    searchedApplications: 0,
    ttPositionHits: 0,
    ttScoreReuses: 0,
    ttCutoffs: 0,
    ttOrderingOnly: 0,
  }
}

export interface SearchLimits {
  deadline: number
  now: () => number
  signal?: AbortSignal
  onNode?: (event: SearchTraceEvent) => void
  disableLmr?: boolean
  stats?: SearchStats
  maxNodes?: number
}

export class SearchInterruptedError extends Error {
  readonly reason: 'timeout' | 'abort' | 'node_limit'

  constructor(reason: 'timeout' | 'abort' | 'node_limit') {
    super(
      reason === 'abort'
        ? 'Search aborted'
        : reason === 'node_limit'
          ? 'Search node limit reached'
          : 'Search time limit reached'
    )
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
  if (
    limits.maxNodes !== undefined &&
    limits.stats &&
    limits.stats.nodes + limits.stats.qNodes >= limits.maxNodes
  ) {
    throw new SearchInterruptedError('node_limit')
  }
  if (limits.now() >= limits.deadline) {
    throw new SearchInterruptedError('timeout')
  }
}
