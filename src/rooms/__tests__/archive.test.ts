import { describe, expect, it } from 'vitest'
import { getPieceAtSquare } from '../../utils/board'
import { pgnDownload, toArchivedGame } from '../archive'
import { replayPosition } from '../replay'
import { createRoomRecord } from '../rules'
import { handleGameHttp } from '../http'
import { parseAppPage } from '../route'
import { RoomService } from '../service'
import { RoomStore } from '../store'
import type { PromotionPiece, Square } from '../../types/chess'

const PIN = '372159'
const WHITE = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const BLACK = 'b2c3d4e5-f6a7-4890-b123-456789abcdef'
const STRANGER = 'c3d4e5f6-a7b8-4901-8234-56789abcdef0'
const FINISH = Date.UTC(2026, 11, 15)
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555',
  '66666666-6666-4666-8666-666666666666',
  '77777777-7777-4777-8777-777777777777',
  '88888888-8888-4888-8888-888888888888',
  '99999999-9999-4999-8999-999999999999',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
]

function serviceFor(codes: string[]) {
  let codeAt = 0
  let idAt = 0
  return new RoomService(new RoomStore(), {
    pin: () => PIN,
    code: () => codes[codeAt++] ?? 'abc234',
    gameId: () => IDS[idAt++] ?? IDS[0],
  })
}

async function seat(service: RoomService, code: string, now: number, timeControlMs: number) {
  const created = await service.create({ now, timeControlMs })
  expect(created.ok).toBe(true)
  const white = await service.join({ code, pin: PIN, playerId: WHITE, now })
  const black = await service.join({ code, pin: PIN, playerId: BLACK, now })
  expect(white.ok && black.ok).toBe(true)
}

async function play(
  service: RoomService,
  code: string,
  moves: Array<[string, Square, Square, PromotionPiece?]>,
  now: number,
) {
  let revision = 0
  let at = now
  for (const [playerId, from, to, promotion] of moves) {
    const response = await service.move({
      code,
      playerId,
      from,
      to,
      expectedRevision: revision,
      now: at,
      ...(promotion ? { promotion } : {}),
    })
    expect(response.ok).toBe(true)
    if (!response.ok) throw new Error('move failed')
    expect(response.outcome).toBe('accepted')
    revision = response.view.revision
    at += 1
  }
  return at - 1
}

function gamesOf(service: RoomService, playerId: string) {
  const listed = service.listGames(playerId)
  if (!listed.ok) throw new Error('expected a game list')
  return listed.games
}

function sharedOf(game: {
  id: string
  result: string
  pgnText: string
  fenStart: string
  createdAt: string
  moves: ReadonlyArray<{ from: string; to: string; promotion?: string }>
}) {
  return {
    id: game.id,
    result: game.result,
    pgnText: game.pgnText,
    fenStart: game.fenStart,
    createdAt: game.createdAt,
    moves: game.moves,
  }
}

describe('finished games', () => {
  it('stores one timeout result and keeps it when the same room is read, joined, or moved again', async () => {
    const service = serviceFor(['abc234'])
    await seat(service, 'abc234', 0, 1_000)
    const timed = await service.read({ code: 'abc234', playerId: WHITE, now: FINISH })
    expect(timed.ok && timed.outcome).toBe('timeout')

    await service.read({ code: 'abc234', playerId: BLACK, now: FINISH + 1_000 })
    await service.join({ code: 'abc234', pin: PIN, playerId: WHITE, now: FINISH + 2_000 })
    await service.move({
      code: 'abc234',
      playerId: WHITE,
      from: 'e2',
      to: 'e4',
      expectedRevision: timed.ok ? timed.view.revision : 0,
      now: FINISH + 3_000,
    })

    const games = gamesOf(service, WHITE)
    expect(games).toHaveLength(1)
    expect(gamesOf(service, BLACK)).toEqual(games)
    expect(gamesOf(service, STRANGER)).toEqual([])
    expect(games[0]).toMatchObject({
      id: IDS[0],
      result: '0-1',
      fenStart: START_FEN,
      createdAt: new Date(FINISH).toISOString(),
      moves: [],
    })
    expect(games[0]).not.toHaveProperty('whiteId')
    expect(games[0]).not.toHaveProperty('blackId')
    expect(JSON.stringify(games)).not.toContain(WHITE)
    expect(JSON.stringify(games)).not.toContain(BLACK)
    expect(games[0].pgnText).toBe([
      '[Event "Casual game"]',
      '[Site "?"]',
      '[Date "2026.12.15"]',
      '[Round "-"]',
      '[White "White"]',
      '[Black "Black"]',
      '[Result "0-1"]',
      '[Termination "time forfeit"]',
      '',
      '0-1',
      '',
    ].join('\n'))
    expect(service.readGame(games[0].id)).toEqual({ ok: true, game: sharedOf(games[0]) })
    const end = replayPosition(games[0], games[0].moves.length)
    expect(getPieceAtSquare(end.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(end.gameStatus).toBe('active')
  })

  it('writes a Lichess PGN for checkmate and rebuilds that final position from the shared game', async () => {
    const service = serviceFor(['abc235'])
    await seat(service, 'abc235', FINISH, 60_000)
    const finishedAt = await play(service, 'abc235', [
      [WHITE, 'e2', 'e4'],
      [BLACK, 'e7', 'e5'],
      [WHITE, 'd1', 'h5'],
      [BLACK, 'b8', 'c6'],
      [WHITE, 'f1', 'c4'],
      [BLACK, 'g8', 'f6'],
      [WHITE, 'h5', 'f7'],
    ], FINISH + 1)

    const [game] = gamesOf(service, WHITE)
    expect(game.result).toBe('1-0')
    expect(game.createdAt).toBe(new Date(finishedAt).toISOString())
    expect(game.pgnText).toContain('[Result "1-0"]')
    expect(game.pgnText).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
    expect(game.pgnText).not.toContain('Termination')
    expect(game.pgnText).not.toContain('e.p.')
    const file = pgnDownload(game)
    expect(file.filename).toBe(`game-${game.id}.pgn`)
    expect(decodeURIComponent(file.href.slice('data:text/vnd.chess-pgn,'.length))).toBe(game.pgnText)

    const end = replayPosition(game, game.moves.length)
    expect(getPieceAtSquare(end.board, 'f7')).toMatchObject({ type: 'queen', color: 'white' })
    expect(end.gameStatus).toBe('checkmate')
    expect(replayPosition(game, 99).gameStatus).toBe('checkmate')
    const start = replayPosition(game, 0)
    expect(getPieceAtSquare(start.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(getPieceAtSquare(start.board, 'd1')).toMatchObject({ type: 'queen', color: 'white' })
    expect(getPieceAtSquare(start.board, 'f7')).toMatchObject({ type: 'pawn', color: 'black' })
    expect(replayPosition(game, -1).moveHistory).toHaveLength(0)
  })

  it('drops the en passant mark from the PGN of a finished game', async () => {
    const service = serviceFor(['abc236'])
    await seat(service, 'abc236', 0, 60_000)
    await play(service, 'abc236', [
      [WHITE, 'e2', 'e4'],
      [BLACK, 'a7', 'a6'],
      [WHITE, 'e4', 'e5'],
      [BLACK, 'd7', 'd5'],
      [WHITE, 'e5', 'd6'],
    ], 1)
    const timed = await service.read({ code: 'abc236', playerId: BLACK, now: 120_000 })
    expect(timed.ok && timed.view.status).toBe('white_wins')

    const [game] = gamesOf(service, WHITE)
    expect(game.result).toBe('1-0')
    expect(game.pgnText).toContain('exd6')
    expect(game.pgnText).not.toContain('e.p.')
    expect(game.pgnText).toContain('[Termination "time forfeit"]')
    expect(gamesOf(service, WHITE)).toHaveLength(1)
  })

  it('lists the latest 10 finished games for that player, newest first', async () => {
    const codes = ['abc237', 'abc238', 'abc239', 'abc23a', 'abc23b', 'abc23c', 'abc23d', 'abc23e', 'abc23f', 'abc23g', 'abc23h']
    const service = serviceFor(codes)
    for (let index = 0; index < codes.length; index += 1) {
      const code = codes[index] ?? 'abc234'
      await seat(service, code, 0, 1_000)
      await service.read({ code, playerId: WHITE, now: FINISH + index * 86_400_000 })
    }

    const games = gamesOf(service, WHITE)
    expect(games).toHaveLength(10)
    expect(games.map((game) => game.createdAt)).toEqual(
      Array.from({ length: 10 }, (_, index) => new Date(FINISH + (10 - index) * 86_400_000).toISOString()),
    )
    expect(games.map((game) => game.id)).not.toContain(IDS[0])
    expect(games[0]?.id).toBe(IDS[10])
  })

  it('serves the list to that player and the replay to anyone with the link', async () => {
    const service = serviceFor(['abc23j'])
    await seat(service, 'abc23j', 0, 1_000)
    await service.read({ code: 'abc23j', playerId: WHITE, now: FINISH })
    const [game] = gamesOf(service, WHITE)

    const missingPlayer = await handleGameHttp({ method: 'GET', url: '/api/games' }, service)
    expect(missingPlayer).toEqual({ status: 400, body: { ok: false, error: 'bad_request' } })
    const posted = await handleGameHttp({ method: 'POST', url: '/api/games', body: {} }, service)
    expect(posted).toEqual({ status: 405, body: { ok: false, error: 'bad_request' } })

    const list = await handleGameHttp({ method: 'GET', url: `/api/games?playerId=${WHITE}` }, service)
    expect(list.status).toBe(200)
    expect(list.body).toEqual({ ok: true, games: [game] })
    expect(JSON.stringify(list.body)).not.toContain(WHITE)
    expect(JSON.stringify(list.body)).not.toContain(BLACK)

    const shared = await handleGameHttp({ method: 'GET', url: `/api/games/${game.id}` }, service)
    expect(shared).toEqual({
      status: 200,
      body: {
        ok: true,
        game: {
          id: game.id,
          result: game.result,
          pgnText: game.pgnText,
          fenStart: game.fenStart,
          createdAt: game.createdAt,
          moves: game.moves,
        },
      },
    })
    expect(JSON.stringify(shared.body)).not.toContain(WHITE)
    expect(JSON.stringify(shared.body)).not.toContain(BLACK)
    expect(JSON.stringify(shared.body)).not.toContain('pin')

    const absent = await handleGameHttp({ method: 'GET', url: '/api/games/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }, service)
    expect(absent).toEqual({ status: 404, body: { ok: false, error: 'not_found' } })
    const broken = await handleGameHttp({ method: 'GET', url: '/api/games/%E0%A4%A' }, service)
    expect(broken).toEqual({ status: 404, body: { ok: false, error: 'not_found' } })
    expect(service.listGames('not a player').ok).toBe(false)
  })

  it('gives a generated id that the replay page can open', async () => {
    const service = new RoomService(new RoomStore(), { pin: () => PIN, code: () => 'abc23k' })
    await seat(service, 'abc23k', 0, 1_000)
    await service.read({ code: 'abc23k', playerId: WHITE, now: FINISH })
    const [game] = gamesOf(service, WHITE)
    expect(parseAppPage(`http://localhost:3000/game/${game.id}`)).toEqual({ page: 'replay', id: game.id })
    expect(service.readGame(game.id)).toEqual({ ok: true, game: sharedOf(game) })
  })

  it('records a draw as a half result without a timeout mark', () => {
    const record = createRoomRecord({ code: 'abc234', pinHash: 'hash', timeControlMs: 1_000 })
    record.whiteId = WHITE
    record.blackId = BLACK
    record.status = 'draw'
    record.resultReason = 'stalemate'
    const game = toArchivedGame(record, FINISH, () => IDS[12])
    expect(game?.result).toBe('1/2-1/2')
    expect(game?.pgnText).toContain('[Result "1/2-1/2"]')
    expect(game?.pgnText).toContain('\n\n1/2-1/2\n')
    expect(game?.pgnText).not.toContain('Termination')
  })

  it('keeps a room link on the board and opens a game id as a replay', () => {
    expect(parseAppPage('http://localhost:3000/')).toEqual({ page: 'play' })
    expect(parseAppPage('http://localhost:3000/games')).toEqual({ page: 'games' })
    expect(parseAppPage('http://localhost:3000/game/abc234?pin=372159')).toEqual({ page: 'play' })
    expect(parseAppPage(`http://localhost:3000/game/${IDS[0]}`)).toEqual({ page: 'replay', id: IDS[0] })
    expect(parseAppPage('http://localhost:3000/game/%E0%A4%A')).toEqual({ page: 'play' })
  })
})
