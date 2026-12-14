export const MOVE_LATENCY_TARGET_MS = 200

export function assessMoveLatency(submittedAt: number, paintedAt: number): { latencyMs: number; withinTarget: boolean } {
  const latencyMs = paintedAt - submittedAt
  return { latencyMs, withinTarget: latencyMs < MOVE_LATENCY_TARGET_MS }
}
