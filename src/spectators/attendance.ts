export type Seat = 'white' | 'black'
export type Attendance = Seat | 'spectator'

export interface GameSeats {
  white: string | null
  black: string | null
}

/**
 * A saved seat is restored first. Anyone who does not match a seat is a spectator,
 * including an arrival that opened the watch link without a seat.
 */
export function resolveAttendance(seats: GameSeats, playerId: string | null): Attendance {
  if (playerId && seats.white === playerId) return 'white'
  if (playerId && seats.black === playerId) return 'black'
  return 'spectator'
}
