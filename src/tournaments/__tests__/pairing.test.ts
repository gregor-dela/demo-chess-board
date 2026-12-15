import { describe, expect, it } from 'vitest'
import { roundRobinPairings, swissRound, type SwissPlayer } from '../pairing'

function ids(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `p${index + 1}`)
}

function pairKey(whiteId: string, blackId: string): string {
  return [whiteId, blackId].sort().join(':')
}

function player(id: string, seed: number, overrides: Partial<SwissPlayer> = {}): SwissPlayer {
  return {
    id,
    seed,
    score: 0,
    opponents: [],
    whiteGames: 0,
    blackGames: 0,
    byes: 0,
    ...overrides,
  }
}

describe('round robin pairings', () => {
  it('gives eight players seven rounds and twenty-eight unique games', () => {
    const rounds = roundRobinPairings(ids(8))

    expect(rounds).toHaveLength(7)
    const seen = new Set<string>()
    for (const round of rounds) {
      expect(round.byeId).toBeNull()
      expect(round.games).toHaveLength(4)
      const seated = new Set<string>()
      for (const game of round.games) {
        expect(game.whiteId).not.toBe(game.blackId)
        seated.add(game.whiteId)
        seated.add(game.blackId)
        const key = pairKey(game.whiteId, game.blackId)
        expect(seen.has(key)).toBe(false)
        seen.add(key)
      }
      expect(seated.size).toBe(8)
    }
    expect(seen.size).toBe(28)
  })

  it('gives an odd field one bye per round and one bye per player', () => {
    const field = ids(5)
    const rounds = roundRobinPairings(field)

    expect(rounds).toHaveLength(5)
    const byes: string[] = []
    const seen = new Set<string>()
    for (const round of rounds) {
      expect(round.byeId).not.toBeNull()
      byes.push(round.byeId as string)
      expect(round.games).toHaveLength(2)
      const seated = new Set<string>([round.byeId as string])
      for (const game of round.games) {
        seated.add(game.whiteId)
        seated.add(game.blackId)
        const key = pairKey(game.whiteId, game.blackId)
        expect(seen.has(key)).toBe(false)
        seen.add(key)
      }
      expect(seated).toEqual(new Set(field))
    }
    expect(new Set(byes)).toEqual(new Set(field))
    expect(seen.size).toBe(10)
  })

  it('balances white and black within one game for every player', () => {
    const field = ids(8)
    const white = new Map<string, number>()
    const black = new Map<string, number>()
    for (const id of field) {
      white.set(id, 0)
      black.set(id, 0)
    }
    for (const round of roundRobinPairings(field)) {
      for (const game of round.games) {
        white.set(game.whiteId, (white.get(game.whiteId) ?? 0) + 1)
        black.set(game.blackId, (black.get(game.blackId) ?? 0) + 1)
      }
    }
    for (const id of field) {
      expect(Math.abs((white.get(id) ?? 0) - (black.get(id) ?? 0))).toBeLessThanOrEqual(1)
    }
  })
})

describe('Swiss pairings', () => {
  it('folds the first round so seed 1 plays the last seed', () => {
    const field = ids(16).map((id, seed) => player(id, seed))
    const round = swissRound(field)

    expect(round).not.toBeNull()
    expect(round?.byeId).toBeNull()
    expect(round?.games).toHaveLength(8)
    const pairs = round?.games.map((game) => pairKey(game.whiteId, game.blackId)).sort()
    expect(pairs).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => pairKey(`p${seed}`, `p${17 - seed}`)).sort(),
    )
  })

  it('pairs equal scores together and skips a previous opponent', () => {
    const field = ids(8).map((id, seed) => player(id, seed, {
      score: seed < 4 ? 1 : 0,
      opponents: [`p${8 - seed}`],
    }))
    const round = swissRound(field)

    expect(round).not.toBeNull()
    for (const game of round?.games ?? []) {
      const white = field.find((entry) => entry.id === game.whiteId)
      const black = field.find((entry) => entry.id === game.blackId)
      expect(white?.score).toBe(black?.score)
      expect(white?.opponents).not.toContain(game.blackId)
      expect(black?.opponents).not.toContain(game.whiteId)
    }
  })

  it('plays five rounds for sixteen players without a repeated opponent or a bye', () => {
    let field = ids(16).map((id, seed) => player(id, seed))
    const seen = new Set<string>()
    for (let roundNumber = 0; roundNumber < 5; roundNumber += 1) {
      const round = swissRound(field)
      expect(round?.byeId).toBeNull()
      expect(round?.games).toHaveLength(8)
      const score = new Map(field.map((entry) => [entry.id, entry.score]))
      for (const game of round?.games ?? []) {
        const key = pairKey(game.whiteId, game.blackId)
        expect(seen.has(key)).toBe(false)
        seen.add(key)
        if (roundNumber === 1) expect(score.get(game.whiteId)).toBe(score.get(game.blackId))
      }
      field = field.map((entry) => {
        const game = round?.games.find((item) => item.whiteId === entry.id || item.blackId === entry.id)
        if (!game) return entry
        const white = game.whiteId === entry.id
        const opponentId = white ? game.blackId : game.whiteId
        const won = entry.seed < field.find((candidate) => candidate.id === opponentId)!.seed
        return {
          ...entry,
          score: entry.score + (won ? 1 : 0),
          opponents: [...entry.opponents, opponentId],
          whiteGames: entry.whiteGames + (white ? 1 : 0),
          blackGames: entry.blackGames + (white ? 0 : 1),
        }
      })
    }
    expect(seen.size).toBe(40)
  })

  it('gives the bye to the lowest player when every player has already had one', () => {
    const field = ids(3).map((id, seed) => player(id, seed, { byes: 1 }))
    expect(swissRound(field)?.byeId).toBe('p3')
  })

  it('gives the bye to the lowest player who has not had one', () => {
    const field = ids(5).map((id, seed) => player(id, seed, seed === 4 ? { byes: 1, score: 1 } : {}))
    const round = swissRound(field)

    expect(round?.byeId).toBe('p4')
    expect(round?.games).toHaveLength(2)
    const seated = new Set([round?.byeId, ...(round?.games ?? []).flatMap((game) => [game.whiteId, game.blackId])])
    expect(seated).toEqual(new Set(ids(5)))
  })

  it('gives white to the player who has had it less often', () => {
    const round = swissRound([
      player('p1', 0, { whiteGames: 2, blackGames: 0, opponents: ['p3'] }),
      player('p2', 1, { whiteGames: 0, blackGames: 2, opponents: ['p4'] }),
      player('p3', 2, { opponents: ['p1'] }),
      player('p4', 3, { opponents: ['p2'] }),
    ])

    const game = round?.games.find((item) => item.whiteId === 'p2' || item.blackId === 'p2')
    expect(game?.whiteId).toBe('p2')
  })

  it('returns no round when the remaining players have all met', () => {
    expect(swissRound([
      player('p1', 0, { opponents: ['p2'] }),
      player('p2', 1, { opponents: ['p1'] }),
    ])).toBeNull()
  })
})
