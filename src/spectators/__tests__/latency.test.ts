import { MOVE_LATENCY_TARGET_MS, assessMoveLatency } from '../latency'

describe('assessMoveLatency', () => {
  it('measures the gap from submission until the other board paints', () => {
    expect(assessMoveLatency(1_000, 1_040)).toEqual({ latencyMs: 40, withinTarget: true })
  })

  it('treats the target as under 200 ms', () => {
    expect(MOVE_LATENCY_TARGET_MS).toBe(200)
    expect(assessMoveLatency(1_000, 1_199).withinTarget).toBe(true)
    expect(assessMoveLatency(1_000, 1_200).withinTarget).toBe(false)
    expect(assessMoveLatency(1_000, 1_250)).toEqual({ latencyMs: 250, withinTarget: false })
  })
})
