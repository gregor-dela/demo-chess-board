export interface RoomTurn {
  roomId: string
  opponent: string
  clock: string
  yourTurn: boolean
}

export function roomTurnBody(turn: RoomTurn): string | null {
  const roomId = turn.roomId.trim()
  if (!turn.yourTurn || roomId === '') return null
  return `Tvoj turn je v igri ${roomId} proti ${turn.opponent} (potek ${turn.clock}) - naredi potezo`
}
