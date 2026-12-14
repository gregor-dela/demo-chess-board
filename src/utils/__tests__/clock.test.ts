import { describe, expect, it } from 'vitest'
import { resumeClock, settleMove, startClock } from '../clock'

describe('Fischer clock', () => {
  it('starts both sides with the preset and a deadline for white', () => {
    const now = 1_000_000
    const clock = startClock(60_000, 0, now)
    expect(clock.whiteMs).toBe(60_000)
    expect(clock.blackMs).toBe(60_000)
    expect(clock.incrementMs).toBe(0)
    expect(clock.deadline).toBe(now + 60_000)
  })

  it('flags at the deadline before awarding the increment', () => {
    const now = 1_000_000
    const clock = startClock(60_000, 3_000, now)
    const settled = settleMove(clock, 'white', now + 60_000)
    expect(settled.kind).toBe('flag')
    if (settled.kind !== 'flag') return
    expect(settled.loser).toBe('white')
    expect(settled.clock.whiteMs).toBe(0)
    expect(settled.clock.blackMs).toBe(60_000)
    expect(settled.clock.deadline).toBeNull()
  })

  it('adds the increment only after a move that still has time', () => {
    const now = 1_000_000
    const clock = startClock(300_000, 3_000, now)
    const movedAt = now + 10_000
    const settled = settleMove(clock, 'white', movedAt)
    expect(settled.kind).toBe('moved')
    if (settled.kind !== 'moved') return
    expect(settled.clock.whiteMs).toBe(293_000)
    expect(settled.clock.blackMs).toBe(300_000)
    expect(settled.clock.deadline).toBe(movedAt + 300_000)
  })

  it('rebases the deadline from the stored remaining time', () => {
    const clock = { initialMs: 60_000, whiteMs: 12_000, blackMs: 40_000, incrementMs: 0, deadline: 50 }
    const resumed = resumeClock(clock, 'black', 9_000)
    expect(resumed.blackMs).toBe(40_000)
    expect(resumed.deadline).toBe(49_000)
  })
})
