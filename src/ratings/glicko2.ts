const SCALE = 173.7178
const EPSILON = 0.000001

export const GLICKO_TAU = 0.5
export const INITIAL_RATING = 1500
export const INITIAL_RD = 350
export const INITIAL_VOLATILITY = 0.06

export interface GlickoRating {
  rating: number
  rd: number
  volatility: number
}

export interface PeriodGame {
  opponent: GlickoRating
  score: 0 | 0.5 | 1
}

export interface RatingPeriod {
  tau: number
  games: readonly PeriodGame[]
}

export interface PlayerProfile extends GlickoRating {
  id: string
  displayName: string
  gamesPlayed: number
  won: number
  lost: number
  draw: number
}

export type MatchScore = 'white' | 'black' | 'draw'

function gOf(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI))
}

function expectedScore(mu: number, muOpponent: number, phiOpponent: number): number {
  return 1 / (1 + Math.exp(-gOf(phiOpponent) * (mu - muOpponent)))
}

export function updateGlicko2(player: GlickoRating, period: RatingPeriod): GlickoRating {
  const mu = (player.rating - INITIAL_RATING) / SCALE
  const phi = player.rd / SCALE
  if (period.games.length === 0) {
    return {
      rating: player.rating,
      rd: SCALE * Math.sqrt(phi * phi + player.volatility * player.volatility),
      volatility: player.volatility,
    }
  }

  const rows = period.games.map((game) => {
    const muOpponent = (game.opponent.rating - INITIAL_RATING) / SCALE
    const phiOpponent = game.opponent.rd / SCALE
    const estimate = expectedScore(mu, muOpponent, phiOpponent)
    const weight = gOf(phiOpponent)
    return { estimate, weight, score: game.score }
  })
  let varianceSum = 0
  let outcomeSum = 0
  for (const row of rows) {
    varianceSum += row.weight * row.weight * row.estimate * (1 - row.estimate)
    outcomeSum += row.weight * (row.score - row.estimate)
  }
  const variance = 1 / varianceSum
  const delta = variance * outcomeSum
  const sigma = newVolatility(phi, player.volatility, variance, delta, period.tau)
  const phiStar = Math.sqrt(phi * phi + sigma * sigma)
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / variance)
  return {
    rating: SCALE * (mu + phiPrime * phiPrime * outcomeSum) + INITIAL_RATING,
    rd: SCALE * phiPrime,
    volatility: sigma,
  }
}

function newVolatility(phi: number, volatility: number, variance: number, delta: number, tau: number): number {
  const a = Math.log(volatility * volatility)
  const phiSquared = phi * phi
  const f = (x: number) => {
    const exponent = Math.exp(x)
    const numerator = exponent * (delta * delta - phiSquared - variance - exponent)
    const denominator = 2 * (phiSquared + variance + exponent) ** 2
    return numerator / denominator - (x - a) / (tau * tau)
  }
  let left = a
  let right = delta * delta > phiSquared + variance
    ? Math.log(delta * delta - phiSquared - variance)
    : shrinkUntilNegative(f, a, tau)
  let leftValue = f(left)
  let rightValue = f(right)
  while (Math.abs(right - left) > EPSILON) {
    const next = left + ((left - right) * leftValue) / (rightValue - leftValue)
    const nextValue = f(next)
    if (nextValue * rightValue <= 0) {
      left = right
      leftValue = rightValue
    } else {
      leftValue /= 2
    }
    right = next
    rightValue = nextValue
  }
  return Math.exp(left / 2)
}

function shrinkUntilNegative(f: (x: number) => number, a: number, tau: number): number {
  let k = 1
  while (f(a - k * tau) < 0) k += 1
  return a - k * tau
}

export function newProfile(id: string, displayName: string): PlayerProfile {
  return {
    id,
    displayName,
    rating: INITIAL_RATING,
    rd: INITIAL_RD,
    volatility: INITIAL_VOLATILITY,
    gamesPlayed: 0,
    won: 0,
    lost: 0,
    draw: 0,
  }
}

function withResult(profile: PlayerProfile, next: GlickoRating, score: 0 | 0.5 | 1): PlayerProfile {
  return {
    ...profile,
    rating: next.rating,
    rd: next.rd,
    volatility: next.volatility,
    gamesPlayed: profile.gamesPlayed + 1,
    won: profile.won + (score === 1 ? 1 : 0),
    lost: profile.lost + (score === 0 ? 1 : 0),
    draw: profile.draw + (score === 0.5 ? 1 : 0),
  }
}

export function rateMatch(
  white: PlayerProfile,
  black: PlayerProfile,
  score: MatchScore,
  tau: number,
): { white: PlayerProfile; black: PlayerProfile } {
  const whiteScore = score === 'white' ? 1 : score === 'draw' ? 0.5 : 0
  const blackScore = score === 'black' ? 1 : score === 'draw' ? 0.5 : 0
  return {
    white: withResult(white, updateGlicko2(white, {
      tau,
      games: [{ opponent: black, score: whiteScore }],
    }), whiteScore),
    black: withResult(black, updateGlicko2(black, {
      tau,
      games: [{ opponent: white, score: blackScore }],
    }), blackScore),
  }
}

export function rankedPlayers(players: readonly PlayerProfile[], limit: number): PlayerProfile[] {
  return players
    .filter((player) => player.gamesPlayed > 0)
    .sort((left, right) => right.rating - left.rating || left.id.localeCompare(right.id))
    .slice(0, limit)
}

export function formatRating(ratingValue: number, rd: number): string {
  return `${Math.round(ratingValue)} [${Math.round(rd)}]`
}
