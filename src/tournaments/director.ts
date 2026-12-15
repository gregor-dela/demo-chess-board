import { createAnonymousPlayer, renamePlayer } from '../utils/playerIdentity'
import { roundRobinPairings, swissRound, type PairingRound, type SwissPlayer } from './pairing'
import { standings } from './standings'
import type { RoomService } from '../rooms/service'

export const OPEN_TOURNAMENT_NAME = 'Open Tournament'
export const OPEN_TOURNAMENT_CAPACITY = 100

export const TIME_CONTROL_MS = {
  bullet: 60_000,
  blitz: 3 * 60_000,
  rapid: 10 * 60_000,
} as const

export type TimeControlId = keyof typeof TIME_CONTROL_MS
export type TournamentFormat = 'round_robin' | 'swiss'
export type TournamentStatus = 'registration' | 'running' | 'done'
export type GameResult = 'white' | 'black' | 'draw'
export type TournamentError = 'bad_request' | 'not_found' | 'full' | 'conflict' | 'unavailable' | 'forbidden'

export interface TournamentPairingView {
  round: number
  whiteName: string
  blackName: string
  roomCode: string
  result: GameResult | null
}

export interface TournamentView {
  id: string
  name: string
  status: TournamentStatus
  format: TournamentFormat
  timeControl: TimeControlId
  capacity: number
  registered: number
  rounds: number
  currentRound: number
  standings: {
    rank: number
    displayName: string
    points: number
    buchholz: number
  }[]
  pairings: TournamentPairingView[]
  byes: { round: number; displayName: string }[]
  you: {
    registered: boolean
    color: 'white' | 'black' | null
    opponentName: string | null
    roomCode: string | null
    pin: string | null
    bye: boolean
  }
}

export type TournamentResponse =
  | { ok: true; tournament: TournamentView; token?: string }
  | { ok: false; error: TournamentError }

interface Seat {
  id: string
  displayName: string
  seed: number
}

interface Match {
  round: number
  whiteId: string
  blackId: string
  roomCode: string
  pin: string
  result: GameResult | null
  whiteOpened: boolean
  blackOpened: boolean
}

interface Tournament {
  id: string
  name: string
  status: TournamentStatus
  format: TournamentFormat
  timeControl: TimeControlId
  rounds: number
  currentRound: number
  players: Seat[]
  matches: Match[]
  byes: { round: number; playerId: string }[]
  creatorId: string
  creatorToken: string
  organizers: Set<string>
  credentials: Map<string, string>
}

function isFormat(value: string): value is TournamentFormat {
  return value === 'round_robin' || value === 'swiss'
}

function isTimeControl(value: string): value is TimeControlId {
  return value === 'bullet' || value === 'blitz' || value === 'rapid'
}

function guestFrom(playerId: string, displayName: string) {
  try {
    return renamePlayer(createAnonymousPlayer(playerId), displayName)
  } catch {
    return null
  }
}

function maxRounds(count: number): number {
  if (count < 2) return 0
  return count % 2 === 0 ? count - 1 : count
}

function nameOf(names: ReadonlyMap<string, string>, id: string): string {
  return names.get(id) ?? ''
}

const DEFAULT_MAX_QUEUES = 64

export class TournamentDirector {
  private readonly tournaments = new Map<string, Tournament>()
  private readonly tails = new Map<string, Promise<void>>()

  constructor(
    private readonly rooms: RoomService,
    private readonly createId: () => string = () => crypto.randomUUID(),
    private readonly options: { maxQueues?: number; createToken?: () => string } = {},
  ) {}

  private token(): string {
    return this.options.createToken ? this.options.createToken() : crypto.randomUUID()
  }

  private queued(id: string, run: () => Promise<TournamentResponse>): Promise<TournamentResponse> {
    if (!this.tails.has(id) && this.tails.size >= (this.options.maxQueues ?? DEFAULT_MAX_QUEUES)) {
      return Promise.resolve({ ok: false, error: 'unavailable' })
    }
    const previous = this.tails.get(id) ?? Promise.resolve()
    const next = previous.then(async () => {
      try {
        return await run()
      } finally {
        if (!this.tournaments.has(id)) this.tails.delete(id)
      }
    })
    this.tails.set(id, next.then(() => undefined, () => undefined))
    return next
  }

  private actor(tournament: Tournament, token: string | undefined): string | null {
    if (!token) return null
    return tournament.credentials.get(token) ?? null
  }

  create(input: { format: string; timeControl: string; rounds?: number; playerId?: string }): TournamentResponse {
    if (!isFormat(input.format) || !isTimeControl(input.timeControl) || !input.playerId) {
      return { ok: false, error: 'bad_request' }
    }
    let creatorId = ''
    try {
      creatorId = createAnonymousPlayer(input.playerId).id
    } catch {
      return { ok: false, error: 'bad_request' }
    }
    if (input.format === 'swiss') {
      const rounds = input.rounds
      if (rounds === undefined || !Number.isInteger(rounds) || rounds < 1 || rounds >= OPEN_TOURNAMENT_CAPACITY) {
        return { ok: false, error: 'bad_request' }
      }
    }
    const creatorToken = this.token()
    const tournament: Tournament = {
      id: this.createId(),
      name: OPEN_TOURNAMENT_NAME,
      status: 'registration',
      format: input.format,
      timeControl: input.timeControl,
      rounds: input.format === 'swiss' && input.rounds !== undefined ? input.rounds : 0,
      currentRound: 0,
      players: [],
      matches: [],
      byes: [],
      creatorId,
      creatorToken,
      organizers: new Set([creatorId]),
      credentials: new Map([[creatorToken, creatorId]]),
    }
    this.tournaments.set(tournament.id, tournament)
    return { ok: true, tournament: this.toView(tournament, ''), token: creatorToken }
  }

  register(input: { id: string; playerId: string; displayName: string }): Promise<TournamentResponse> {
    return this.queued(input.id, async () => {
      const tournament = this.tournaments.get(input.id)
      if (!tournament) return { ok: false, error: 'not_found' }
      if (tournament.status !== 'registration') return { ok: false, error: 'conflict' }
      const guest = guestFrom(input.playerId, input.displayName)
      if (!guest) return { ok: false, error: 'bad_request' }
      if (tournament.players.some((player) => player.id === guest.id)) return { ok: false, error: 'conflict' }
      if (tournament.players.length >= OPEN_TOURNAMENT_CAPACITY) return { ok: false, error: 'full' }
      tournament.players.push({ id: guest.id, displayName: guest.displayName, seed: tournament.players.length })
      const token = this.token()
      tournament.credentials.set(token, guest.id)
      return { ok: true, tournament: this.toView(tournament, guest.id), token }
    })
  }

  authorize(input: { id: string; token: string; playerId: string }): Promise<TournamentResponse> {
    return this.queued(input.id, async () => {
      const tournament = this.tournaments.get(input.id)
      if (!tournament) return { ok: false, error: 'not_found' }
      if (input.token !== tournament.creatorToken) return { ok: false, error: 'forbidden' }
      if (!tournament.players.some((player) => player.id === input.playerId)) return { ok: false, error: 'bad_request' }
      tournament.organizers.add(input.playerId)
      return { ok: true, tournament: this.toView(tournament, input.playerId) }
    })
  }

  start(input: { id: string; now: number; token?: string }): Promise<TournamentResponse> {
    return this.queued(input.id, async () => {
      const tournament = this.tournaments.get(input.id)
      if (!tournament) return { ok: false, error: 'not_found' }
      const actor = this.actor(tournament, input.token)
      if (!actor || !tournament.organizers.has(actor)) return { ok: false, error: 'forbidden' }
      if (tournament.status !== 'registration') return { ok: false, error: 'conflict' }
      const limit = maxRounds(tournament.players.length)
      const rounds = tournament.format === 'round_robin' ? limit : tournament.rounds
      if (rounds < 1 || rounds > limit) return { ok: false, error: 'bad_request' }
      const outcome = await this.openRound(tournament, 1, input.now)
      if (outcome !== 'opened') return { ok: false, error: 'unavailable' }
      tournament.rounds = rounds
      tournament.status = 'running'
      return { ok: true, tournament: this.toView(tournament, actor) }
    })
  }

  read(input: { id: string; now: number; token?: string }): Promise<TournamentResponse> {
    return this.queued(input.id, async () => {
      const tournament = this.tournaments.get(input.id)
      if (!tournament) return { ok: false, error: 'not_found' }
      await this.sync(tournament, input.now)
      return { ok: true, tournament: this.toView(tournament, this.actor(tournament, input.token) ?? '') }
    })
  }

  arrive(input: { id: string; token: string; now: number }): Promise<TournamentResponse> {
    return this.queued(input.id, async () => {
      const tournament = this.tournaments.get(input.id)
      if (!tournament) return { ok: false, error: 'not_found' }
      const actor = this.actor(tournament, input.token)
      if (!actor) return { ok: false, error: 'forbidden' }
      const match = tournament.matches.find((item) => (
        item.round === tournament.currentRound && (item.whiteId === actor || item.blackId === actor)
      ))
      if (match && match.result === null) {
        if (match.whiteId === actor) match.whiteOpened = true
        if (match.blackId === actor) match.blackOpened = true
        if (match.whiteOpened && match.blackOpened) await this.rooms.releaseClock(match.roomCode, input.now)
      }
      return { ok: true, tournament: this.toView(tournament, actor) }
    })
  }

  private swissPlayers(tournament: Tournament): SwissPlayer[] {
    const rows = standings(
      tournament.players.map((player) => ({ id: player.id, seed: player.seed })),
      tournament.matches.map((match) => ({ whiteId: match.whiteId, blackId: match.blackId, result: match.result })),
      tournament.byes.map((bye) => bye.playerId),
    )
    const points = new Map(rows.map((row) => [row.playerId, row.points]))
    return tournament.players.map((player) => ({
      id: player.id,
      seed: player.seed,
      score: points.get(player.id) ?? 0,
      opponents: tournament.matches
        .filter((match) => match.whiteId === player.id || match.blackId === player.id)
        .map((match) => (match.whiteId === player.id ? match.blackId : match.whiteId)),
      whiteGames: tournament.matches.filter((match) => match.whiteId === player.id).length,
      blackGames: tournament.matches.filter((match) => match.blackId === player.id).length,
      byes: tournament.byes.filter((bye) => bye.playerId === player.id).length,
    }))
  }

  private pairingFor(tournament: Tournament, round: number): PairingRound | null {
    if (tournament.format === 'round_robin') {
      return roundRobinPairings(tournament.players.map((player) => player.id))[round - 1] ?? null
    }
    return swissRound(this.swissPlayers(tournament))
  }

  private async openRound(tournament: Tournament, round: number, now: number): Promise<'opened' | 'done' | 'failed'> {
    if (tournament.matches.some((match) => match.round === round)) return 'opened'
    const pairing = this.pairingFor(tournament, round)
    if (!pairing) return 'done'
    const matches: Match[] = []
    for (const game of pairing.games) {
      const created = await this.rooms.create({ now, timeControlMs: TIME_CONTROL_MS[tournament.timeControl] })
      if (!created.ok || created.outcome !== 'created') return 'failed'
      const white = await this.rooms.join({
        code: created.view.code,
        pin: created.pin,
        playerId: game.whiteId,
        now,
      })
      const black = await this.rooms.join({
        code: created.view.code,
        pin: created.pin,
        playerId: game.blackId,
        now,
      })
      if (!white.ok || !black.ok) return 'failed'
      const held = await this.rooms.holdClock(created.view.code)
      if (!held) return 'failed'
      matches.push({
        round,
        whiteId: game.whiteId,
        blackId: game.blackId,
        roomCode: created.view.code,
        pin: created.pin,
        result: null,
        whiteOpened: false,
        blackOpened: false,
      })
    }
    tournament.matches.push(...matches)
    if (pairing.byeId) tournament.byes.push({ round, playerId: pairing.byeId })
    tournament.currentRound = round
    return 'opened'
  }

  private roundComplete(tournament: Tournament, round: number): boolean {
    return tournament.matches.filter((match) => match.round === round).every((match) => match.result !== null)
  }

  private async sync(tournament: Tournament, now: number): Promise<void> {
    if (tournament.status !== 'running') return
    for (const match of tournament.matches) {
      if (match.result) continue
      const response = await this.rooms.read({ code: match.roomCode, playerId: match.whiteId, now })
      if (!response.ok) continue
      if (response.view.status === 'white_wins') match.result = 'white'
      else if (response.view.status === 'black_wins') match.result = 'black'
      else if (response.view.status === 'draw') match.result = 'draw'
    }
    while (tournament.status === 'running' && this.roundComplete(tournament, tournament.currentRound)) {
      if (tournament.currentRound >= tournament.rounds) {
        tournament.status = 'done'
        break
      }
      const opened = await this.openRound(tournament, tournament.currentRound + 1, now)
      if (opened === 'done') {
        tournament.status = 'done'
        break
      }
      if (opened !== 'opened') break
    }
  }

  private toView(tournament: Tournament, playerId: string): TournamentView {
    const names = new Map(tournament.players.map((player) => [player.id, player.displayName]))
    const rows = standings(
      tournament.players.map((player) => ({ id: player.id, seed: player.seed })),
      tournament.matches.map((match) => ({ whiteId: match.whiteId, blackId: match.blackId, result: match.result })),
      tournament.byes.map((bye) => bye.playerId),
    )
    const mine = tournament.matches.find((match) => (
      match.round === tournament.currentRound && (match.whiteId === playerId || match.blackId === playerId)
    ))
    const opponentId = mine ? (mine.whiteId === playerId ? mine.blackId : mine.whiteId) : null
    return {
      id: tournament.id,
      name: tournament.name,
      status: tournament.status,
      format: tournament.format,
      timeControl: tournament.timeControl,
      capacity: OPEN_TOURNAMENT_CAPACITY,
      registered: tournament.players.length,
      rounds: tournament.rounds,
      currentRound: tournament.currentRound,
      standings: rows.map((row) => ({
        rank: row.rank,
        displayName: nameOf(names, row.playerId),
        points: row.points,
        buchholz: row.buchholz,
      })),
      pairings: tournament.matches
        .filter((match) => match.round === tournament.currentRound)
        .map((match) => ({
          round: match.round,
          whiteName: nameOf(names, match.whiteId),
          blackName: nameOf(names, match.blackId),
          roomCode: match.roomCode,
          result: match.result,
        })),
      byes: tournament.byes
        .filter((bye) => bye.round === tournament.currentRound)
        .map((bye) => ({ round: bye.round, displayName: nameOf(names, bye.playerId) })),
      you: {
        registered: tournament.players.some((player) => player.id === playerId),
        color: mine ? (mine.whiteId === playerId ? 'white' : 'black') : null,
        opponentName: opponentId ? nameOf(names, opponentId) : null,
        roomCode: mine?.roomCode ?? null,
        pin: mine?.pin ?? null,
        bye: tournament.byes.some((bye) => bye.round === tournament.currentRound && bye.playerId === playerId),
      },
    }
  }
}
