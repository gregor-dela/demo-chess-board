import { resolveAttendance } from '../attendance'

describe('resolveAttendance', () => {
  const seats = { white: 'p1', black: 'p2' }

  it('restores a seated player before treating the arrival as a spectator', () => {
    expect(resolveAttendance(seats, 'p1')).toBe('white')
    expect(resolveAttendance(seats, 'p2')).toBe('black')
  })

  it('treats an unseated arrival as a spectator', () => {
    expect(resolveAttendance(seats, 'p3')).toBe('spectator')
    expect(resolveAttendance(seats, null)).toBe('spectator')
    expect(resolveAttendance(seats, '')).toBe('spectator')
    expect(resolveAttendance({ white: null, black: null }, 'p1')).toBe('spectator')
  })
})
