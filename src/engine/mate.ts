export const MATE = 100000
export const MATE_THRESHOLD = 90000

export function scoreForMateIn(fullMoves: number): number {
  return MATE - (fullMoves * 2 - 1)
}
