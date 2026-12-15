export interface StandingPlayer {
  id: string
  seed: number
}

export interface StandingGame {
  whiteId: string
  blackId: string
  result: 'white' | 'black' | 'draw' | null
}

export interface StandingRow {
  playerId: string
  points: number
  buchholz: number
  rank: number
}

export function standings(
  players: readonly StandingPlayer[],
  games: readonly StandingGame[],
  byes: readonly string[],
): StandingRow[] {
  const points = new Map(players.map((player) => [player.id, 0]))
  const opponents = new Map(players.map((player) => [player.id, [] as string[]]))

  for (const playerId of byes) {
    points.set(playerId, (points.get(playerId) ?? 0) + 1)
  }

  for (const game of games) {
    if (game.result === 'white') points.set(game.whiteId, (points.get(game.whiteId) ?? 0) + 1)
    if (game.result === 'black') points.set(game.blackId, (points.get(game.blackId) ?? 0) + 1)
    if (game.result === 'draw') {
      points.set(game.whiteId, (points.get(game.whiteId) ?? 0) + 0.5)
      points.set(game.blackId, (points.get(game.blackId) ?? 0) + 0.5)
    }
    if (game.result === null) continue
    opponents.get(game.whiteId)?.push(game.blackId)
    opponents.get(game.blackId)?.push(game.whiteId)
  }

  const ranked = players.map((player) => ({
    playerId: player.id,
    seed: player.seed,
    points: points.get(player.id) ?? 0,
    buchholz: (opponents.get(player.id) ?? []).reduce((sum, opponentId) => sum + (points.get(opponentId) ?? 0), 0),
  }))
  ranked.sort((left, right) => right.points - left.points || right.buchholz - left.buchholz || left.seed - right.seed)
  return ranked.map((row, index) => ({
    playerId: row.playerId,
    points: row.points,
    buchholz: row.buchholz,
    rank: index + 1,
  }))
}
