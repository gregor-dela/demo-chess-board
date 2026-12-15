import { describe, expect, it } from 'vitest'
import {
  INITIAL_RD,
  INITIAL_RATING,
  INITIAL_VOLATILITY,
  formatRating,
  newProfile,
  rankedPlayers,
  rateMatch,
  updateGlicko2,
  type GlickoRating,
  type PlayerProfile,
} from '../glicko2'

const TAU = 0.5

function rating(ratingValue: number, rd: number, volatility = 0.06): GlickoRating {
  return { rating: ratingValue, rd, volatility }
}

describe('Glicko-2 rating period', () => {
  it('matches Glickman\'s worked example for one rating period', () => {
    const updated = updateGlicko2(rating(1500, 200), {
      tau: TAU,
      games: [
        { opponent: rating(1400, 30), score: 1 },
        { opponent: rating(1550, 100), score: 0 },
        { opponent: rating(1700, 300), score: 0 },
      ],
    })

    expect(updated.rating).toBeCloseTo(1464.06, 1)
    expect(updated.rd).toBeCloseTo(151.52, 2)
    expect(updated.volatility).toBeCloseTo(0.05999, 4)
  })

  it('uses only the games passed in for that period', () => {
    const player = rating(1500, 200)
    const game = { opponent: rating(1400, 30), score: 1 as const }
    const once = updateGlicko2(player, { tau: TAU, games: [game] })
    const twice = updateGlicko2(player, { tau: TAU, games: [game, game] })

    expect(once.rating).not.toBeCloseTo(twice.rating, 3)
    expect(player).toEqual(rating(1500, 200))
  })

  it('widens RD when the period has no games and leaves rating and volatility', () => {
    const player = rating(1500, 200)
    const next = updateGlicko2(player, { tau: TAU, games: [] })

    expect(next.rating).toBe(1500)
    expect(next.volatility).toBe(0.06)
    expect(next.rd).toBeGreaterThan(200)
  })

  it('gives a lower-rated winner a larger gain than the higher-rated winner', () => {
    const lower = rating(1400, 80)
    const higher = rating(1800, 80)
    const upset = updateGlicko2(lower, {
      tau: TAU,
      games: [{ opponent: higher, score: 1 }],
    })
    const favorite = updateGlicko2(higher, {
      tau: TAU,
      games: [{ opponent: lower, score: 1 }],
    })

    expect(upset.rating - lower.rating).toBeGreaterThan(favorite.rating - higher.rating)
  })

  it('keeps ratings finite and ordered by results across 1000 games', () => {
    const count = 8
    let state = 42
    const nextRandom = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      return state / 4294967296
    }
    let players = Array.from({ length: count }, () => rating(INITIAL_RATING, INITIAL_RD, INITIAL_VOLATILITY))

    for (let game = 0; game < 1000; game += 1) {
      const first = Math.floor(nextRandom() * count)
      let second = Math.floor(nextRandom() * (count - 1))
      if (second >= first) second += 1
      const firstWins = nextRandom() < 0.5 + ((first - second) / (count - 1)) * 0.4
      const firstScore = firstWins ? 1 : 0
      const secondScore = firstWins ? 0 : 1
      const nextFirst = updateGlicko2(players[first], {
        tau: TAU,
        games: [{ opponent: players[second], score: firstScore as 0 | 1 }],
      })
      const nextSecond = updateGlicko2(players[second], {
        tau: TAU,
        games: [{ opponent: players[first], score: secondScore as 0 | 1 }],
      })
      players = players.map((player, index) => {
        if (index === first) return nextFirst
        if (index === second) return nextSecond
        return player
      })
    }

    expect(players.every((player) => Number.isFinite(player.rating) && player.rating > 600 && player.rating < 2400)).toBe(true)
    const mean = players.reduce((sum, player) => sum + player.rating, 0) / count
    expect(mean).toBeGreaterThan(1300)
    expect(mean).toBeLessThan(1700)
    const topHalf = players.slice(count / 2).reduce((sum, player) => sum + player.rating, 0)
    const bottomHalf = players.slice(0, count / 2).reduce((sum, player) => sum + player.rating, 0)
    expect(topHalf).toBeGreaterThan(bottomHalf)
  })
})

describe('rated profiles', () => {
  it('starts a new profile at 1500 with RD 350', () => {
    expect(newProfile('ada', 'Ada')).toEqual({
      id: 'ada',
      displayName: 'Ada',
      rating: INITIAL_RATING,
      rd: INITIAL_RD,
      volatility: INITIAL_VOLATILITY,
      gamesPlayed: 0,
      won: 0,
      lost: 0,
      draw: 0,
    })
    expect(INITIAL_RATING).toBe(1500)
    expect(INITIAL_RD).toBe(350)
    expect(INITIAL_VOLATILITY).toBe(0.06)
  })

  it('updates both players from the ratings stored before the game', () => {
    const white = newProfile('white', 'White')
    const black = { ...newProfile('black', 'Black'), rating: 1800, rd: 80 }
    const rated = rateMatch(white, black, 'white', TAU)
    const whitePeriod = updateGlicko2(white, {
      tau: TAU,
      games: [{ opponent: black, score: 1 }],
    })
    const blackPeriod = updateGlicko2(black, {
      tau: TAU,
      games: [{ opponent: white, score: 0 }],
    })

    expect(rated.white.rating).toBeCloseTo(whitePeriod.rating, 6)
    expect(rated.black.rating).toBeCloseTo(blackPeriod.rating, 6)
    expect(rated.white).toMatchObject({ gamesPlayed: 1, won: 1, lost: 0, draw: 0 })
    expect(rated.black).toMatchObject({ gamesPlayed: 1, won: 0, lost: 1, draw: 0 })
    expect(white.rating).toBe(1500)
    expect(black.rating).toBe(1800)
  })

  it('records a draw for both players', () => {
    const white = newProfile('white', 'White')
    const black = newProfile('black', 'Black')
    const rated = rateMatch(white, black, 'draw', TAU)

    expect(rated.white).toMatchObject({ gamesPlayed: 1, won: 0, lost: 0, draw: 1 })
    expect(rated.black).toMatchObject({ gamesPlayed: 1, won: 0, lost: 0, draw: 1 })
  })

  it('lists the ten highest players who have finished a game', () => {
    const players: PlayerProfile[] = Array.from({ length: 12 }, (_, index) => ({
      ...newProfile(`p${String(index).padStart(2, '0')}`, `P${index}`),
      rating: 1400 + index,
      gamesPlayed: index === 3 ? 0 : 1,
    }))
    const ranked = rankedPlayers(players, 10)

    expect(ranked).toHaveLength(10)
    expect(ranked.map((player) => player.id)).toEqual([
      'p11', 'p10', 'p09', 'p08', 'p07', 'p06', 'p05', 'p04', 'p02', 'p01',
    ])
    expect(ranked.some((player) => player.id === 'p03')).toBe(false)
    expect(formatRating(1500, 350)).toBe('1500 [350]')
    expect(formatRating(1464.06, 151.52)).toBe('1464 [152]')
  })
})
