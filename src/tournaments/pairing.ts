export interface SwissPlayer {
  id: string
  seed: number
  score: number
  opponents: readonly string[]
  whiteGames: number
  blackGames: number
  byes: number
}

export interface PairingGame {
  whiteId: string
  blackId: string
}

export interface PairingRound {
  games: PairingGame[]
  byeId: string | null
}

const BYE = '\u0000'

function orient(left: SwissPlayer, right: SwissPlayer, index: number): PairingGame {
  const leftNeed = left.blackGames - left.whiteGames
  const rightNeed = right.blackGames - right.whiteGames
  if (leftNeed !== rightNeed) {
    return leftNeed > rightNeed
      ? { whiteId: left.id, blackId: right.id }
      : { whiteId: right.id, blackId: left.id }
  }
  const lower = left.seed <= right.seed ? left : right
  const higher = lower === left ? right : left
  return index % 2 === 0
    ? { whiteId: lower.id, blackId: higher.id }
    : { whiteId: higher.id, blackId: lower.id }
}

function fold(players: readonly SwissPlayer[]): PairingGame[] {
  const games: PairingGame[] = []
  for (let index = 0; index < players.length / 2; index += 1) {
    const left = players[index]
    const right = players[players.length - 1 - index]
    if (!left || !right) continue
    games.push(orient(left, right, index))
  }
  return games
}

function search(
  remaining: readonly SwissPlayer[],
  played: ReadonlyMap<string, ReadonlySet<string>>,
  games: PairingGame[],
): PairingGame[] | null {
  const [player, ...rest] = remaining
  if (!player) return games
  for (let index = 0; index < rest.length; index += 1) {
    const opponent = rest[index]
    if (!opponent || played.get(player.id)?.has(opponent.id)) continue
    const found = search(
      rest.filter((_, candidate) => candidate !== index),
      played,
      [...games, orient(player, opponent, games.length)],
    )
    if (found) return found
  }
  return null
}

function byeIndex(players: readonly SwissPlayer[]): number {
  for (let index = players.length - 1; index >= 0; index -= 1) {
    if (players[index]?.byes === 0) return index
  }
  return players.length - 1
}

export function swissRound(players: readonly SwissPlayer[]): PairingRound | null {
  const ordered = [...players].sort((left, right) => right.score - left.score || left.seed - right.seed)
  let byeId: string | null = null
  if (ordered.length % 2 === 1) {
    const index = byeIndex(ordered)
    byeId = ordered[index]?.id ?? null
    ordered.splice(index, 1)
  }
  const untouched = players.every((entry) => entry.opponents.length === 0 && entry.byes === 0)
  const games = untouched
    ? fold(ordered)
    : search(ordered, new Map(ordered.map((entry) => [entry.id, new Set(entry.opponents)])), [])
  if (!games) return null
  return { games, byeId }
}

export function roundRobinPairings(ids: readonly string[]): PairingRound[] {
  if (ids.length < 2) return []
  const row = [...ids]
  if (row.length % 2 === 1) row.push(BYE)
  const count = row.length
  const fixed = row[0] ?? BYE
  let rotating = row.slice(1)
  const rounds: { pairs: [string, string][]; byeId: string | null }[] = []

  for (let round = 0; round < count - 1; round += 1) {
    const circle = [fixed, ...rotating]
    const pairs: [string, string][] = []
    let byeId: string | null = null
    for (let index = 0; index < count / 2; index += 1) {
      const left = circle[index] ?? BYE
      const right = circle[count - 1 - index] ?? BYE
      if (left === BYE) byeId = right
      else if (right === BYE) byeId = left
      else pairs.push([left, right])
    }
    rounds.push({ pairs, byeId })
    const last = rotating[rotating.length - 1] ?? BYE
    rotating = [last, ...rotating.slice(0, -1)]
  }

  const stats = new Map<string, SwissPlayer>()
  ids.forEach((id, seed) => {
    stats.set(id, { id, seed, score: 0, opponents: [], whiteGames: 0, blackGames: 0, byes: 0 })
  })

  return rounds.map((round) => {
    const games = round.pairs.map((pair, index) => {
      const left = stats.get(pair[0])
      const right = stats.get(pair[1])
      if (!left || !right) return { whiteId: pair[0], blackId: pair[1] }
      const game = orient(left, right, index)
      const white = stats.get(game.whiteId)
      const black = stats.get(game.blackId)
      if (white) white.whiteGames += 1
      if (black) black.blackGames += 1
      return game
    })
    return { games, byeId: round.byeId }
  })
}
