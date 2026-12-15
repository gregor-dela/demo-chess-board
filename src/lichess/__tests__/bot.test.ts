import { describe, expect, it } from 'vitest'
import { resetTranspositionTable } from '../../engine/ai'
import { resetOpeningBookCache } from '../../engine/openingBook'
import { initialGameState } from '../../hooks/gameReducer'
import { isLegalMoveForTurn } from '../../hooks/moveStateHelpers'
import type { EngineMove, GameState } from '../../types/chess'
import { getPieceAtSquare } from '../../utils/board'
import { runLichessBot, type LichessFetch } from '../bot'

const TOKEN = 'secret-token-value'

interface Call {
  url: string
  method: string
  authorization: string
  accept: string
  contentType: string
  userAgent: string
  body: string
}

type StreamScript =
  | { status: number }
  | { lines: unknown[]; split?: boolean }
  | { error: Error }

class LichessStub {
  readonly calls: Call[] = []
  eventStreams: StreamScript[] = []
  gameStreams: StreamScript[] = []
  acceptError: Error | null = null
  acceptStatus = 200
  moveError: Error | null = null
  onRoundTrip: () => void = () => {}
  private eventIndex = 0
  private gameIndex = 0
  private acceptAttempts = 0

  readonly fetch: LichessFetch = async (url, init) => {
    this.onRoundTrip()
    this.calls.push({
      url,
      method: init?.method ?? 'GET',
      authorization: init?.headers?.Authorization ?? '',
      accept: init?.headers?.Accept ?? '',
      contentType: init?.headers?.['Content-Type'] ?? '',
      userAgent: init?.headers?.['User-Agent'] ?? '',
      body: init?.body ?? '',
    })
    if (url.endsWith('/api/stream/event')) return this.open(this.eventStreams[this.eventIndex++] ?? { lines: [] })
    if (url.includes('/api/bot/game/stream/')) return this.open(this.gameStreams[this.gameIndex++] ?? { lines: [] })
    if (url.endsWith('/accept')) {
      this.acceptAttempts += 1
      if (this.acceptError && this.acceptAttempts === 1) throw this.acceptError
      return { ok: this.acceptStatus >= 200 && this.acceptStatus < 300, status: this.acceptStatus, body: null, text: async () => '' }
    }
    if (url.endsWith('/decline')) return { ok: true, status: 200, body: null, text: async () => '' }
    if (url.includes('/move/')) {
      if (this.moveError) {
        const error = this.moveError
        this.moveError = null
        throw error
      }
      return { ok: true, status: 200, body: null, text: async () => '' }
    }
    return { ok: false, status: 404, body: null, text: async () => '' }
  }

  private open(script: StreamScript) {
    if ('error' in script) throw script.error
    if ('status' in script) return { ok: false, status: script.status, body: null, text: async () => '' }
    return { ok: true, status: 200, body: ndjson(script.lines, script.split ?? false), text: async () => '' }
  }
}

function ndjson(lines: unknown[], split: boolean): ReadableStream<Uint8Array> {
  const text = lines.map(line => typeof line === 'string' ? line : JSON.stringify(line)).join('\n') + '\n'
  const bytes = new TextEncoder().encode(text)
  return new ReadableStream({
    start(controller) {
      if (!split || bytes.length < 2) controller.enqueue(bytes)
      else {
        const mid = Math.floor(bytes.length / 2)
        controller.enqueue(bytes.slice(0, mid))
        controller.enqueue(bytes.slice(mid))
      }
      controller.close()
    },
  })
}

function challenge(id: string, speed: string, variant?: string, who?: { challenger?: string; dest?: string | null }) {
  return {
    type: 'challenge',
    challenge: {
      id,
      speed,
      ...(variant === undefined ? {} : { variant: { key: variant } }),
      challenger: { id: who?.challenger ?? 'opponent' },
      ...(who?.dest === null ? {} : { destUser: { id: who?.dest ?? 'mybot' } }),
    },
  }
}

function gameStart(gameId: string, color: 'white' | 'black', speed = 'rapid', variant = 'standard') {
  return { type: 'gameStart', game: { gameId, color, speed, variant: { key: variant } } }
}

function fullGame(options: {
  moves?: string
  status?: string
  wtime?: number
  btime?: number
  initialFen?: string
  whiteId?: string
  blackId?: string
} = {}) {
  return {
    type: 'gameFull',
    ...(options.initialFen === undefined ? { initialFen: 'startpos' } : { initialFen: options.initialFen }),
    white: { id: options.whiteId ?? 'mybot' },
    black: { id: options.blackId ?? 'opponent' },
    state: {
      type: 'gameState',
      moves: options.moves ?? '',
      wtime: options.wtime ?? 600_000,
      btime: options.btime ?? 600_000,
      status: options.status ?? 'started',
    },
  }
}

function gameState(moves: string, status = 'started', wtime = 600_000, btime = 600_000) {
  return { type: 'gameState', moves, wtime, btime, status }
}

function moveUrls(stub: LichessStub): string[] {
  return stub.calls.filter(call => call.url.includes('/move/')).map(call => call.url)
}

function expectTokenOnlyInHeader(stub: LichessStub, logs: string[]) {
  for (const call of stub.calls) {
    expect(call.url).not.toContain(TOKEN)
    expect(call.body).not.toContain(TOKEN)
    expect(call.authorization).toBe(`Bearer ${TOKEN}`)
  }
  expect(logs.join('\n')).not.toContain(TOKEN)
}

async function play(stub: LichessStub, extra: Partial<Parameters<typeof runLichessBot>[0]> = {}) {
  const logs: string[] = []
  const report = await runLichessBot({
    env: { LICHESS_TOKEN: TOKEN, LICHESS_BOT_ID: 'MyBot' },
    fetch: stub.fetch,
    baseUrl: 'http://lichess.test',
    now: () => 1_000,
    sleep: async () => {},
    log: (line) => logs.push(line),
    playMove: async () => ({ from: 'e2', to: 'e4' }),
    ...extra,
  })
  return { report, logs }
}

describe('Lichess bot', () => {
  it('does not call Lichess when the token or bot id is missing', async () => {
    let called = false
    const fetch: LichessFetch = async () => {
      called = true
      throw new Error(TOKEN)
    }
    const missing = await runLichessBot({ env: { LICHESS_TOKEN: '   ', LICHESS_BOT_ID: '   ' }, fetch })
    expect(missing).toEqual({ reason: 'config', missing: ['LICHESS_TOKEN', 'LICHESS_BOT_ID'] })
    const tokenOnly = await runLichessBot({ env: { LICHESS_BOT_ID: 'mybot' }, fetch })
    expect(tokenOnly).toEqual({ reason: 'config', missing: ['LICHESS_TOKEN'] })
    expect(called).toBe(false)
  })

  it('plays one standard game, posts each of its turns once, and keeps the token in the header', async () => {
    const stub = new LichessStub()
    let clock = 5_000
    stub.onRoundTrip = () => { clock += 80 }
    stub.eventStreams = [{
      split: true,
      lines: [
        'not-json',
        { type: 'challenge', challenge: {} },
        challenge('other', 'rapid', 'standard', { dest: 'someone' }),
        challenge('self', 'rapid', 'standard', { challenger: 'mybot' }),
        challenge('bullet1', 'bullet', 'standard'),
        challenge('blitz1', 'blitz', 'standard'),
        challenge('960', 'rapid', 'chess960'),
        challenge('novariant', 'rapid'),
        challenge('c1', 'rapid', 'standard'),
        challenge('c2', 'classical', 'standard'),
        gameStart('bullet-game', 'white', 'bullet'),
        gameStart('g1', 'white', 'rapid'),
      ],
    }]
    stub.gameStreams = [{
      lines: [
        fullGame({ wtime: 600_000 }),
        { type: 'chatLine', text: 'hi' },
        gameState('', 'started', 600_000),
        gameState('e2e4', 'started', 599_000),
        gameState('e2e4 e7e5', 'started', 598_000),
        gameState('e2e4 e7e5', 'started', 598_000),
        gameState('e2e4 e7e5 g1f3', 'mate', 597_000),
      ],
    }]
    const budgets: number[] = []
    const { report, logs } = await play(stub, {
      now: () => clock,
      playMove: async (_state, thinkMs) => {
        budgets.push(thinkMs)
        const reply: EngineMove = budgets.length === 1 ? { from: 'e2', to: 'e4' } : { from: 'g1', to: 'f3' }
        return reply
      },
    })

    expect(report).toEqual({ reason: 'finished', gameId: 'g1', moves: ['e2e4', 'g1f3'], lateMoves: 0 })
    expect(moveUrls(stub)).toEqual([
      'http://lichess.test/api/bot/game/g1/move/e2e4',
      'http://lichess.test/api/bot/game/g1/move/g1f3',
    ])
    expect(budgets).toEqual([600_000 - 200 - 100, 598_000 - 80 - 100])
    expect(stub.calls.filter(call => call.url.endsWith('/accept')).map(call => call.url)).toEqual([
      'http://lichess.test/api/challenge/c1/accept',
    ])
    expect(stub.calls.filter(call => call.url.endsWith('/decline')).map(call => ({ url: call.url, body: call.body, contentType: call.contentType }))).toEqual([
      { url: 'http://lichess.test/api/challenge/bullet1/decline', body: 'reason=timeControl', contentType: 'application/x-www-form-urlencoded' },
      { url: 'http://lichess.test/api/challenge/blitz1/decline', body: 'reason=timeControl', contentType: 'application/x-www-form-urlencoded' },
      { url: 'http://lichess.test/api/challenge/960/decline', body: 'reason=variant', contentType: 'application/x-www-form-urlencoded' },
      { url: 'http://lichess.test/api/challenge/novariant/decline', body: 'reason=variant', contentType: 'application/x-www-form-urlencoded' },
      { url: 'http://lichess.test/api/challenge/c2/decline', body: 'reason=later', contentType: 'application/x-www-form-urlencoded' },
    ])
    expect(stub.calls.filter(call => call.url.includes('/stream/')).every(call => call.accept === 'application/x-ndjson')).toBe(true)
    expect(stub.calls.every(call => call.userAgent === 'demo-chess-board')).toBe(true)
    expectTokenOnlyInHeader(stub, logs)
  })

  it('reconnects after the event stream drops, then stops when the game is already over', async () => {
    const stub = new LichessStub()
    stub.eventStreams = [
      { lines: [] },
      { lines: [challenge('c1', 'classical', 'standard'), gameStart('g9', 'black', 'classical')] },
    ]
    stub.gameStreams = [{ lines: [fullGame({ status: 'mate', whiteId: 'opponent', blackId: 'mybot' })] }]
    const slept: number[] = []
    const { report } = await play(stub, { sleep: async (ms) => { slept.push(ms) } })
    expect(slept).toEqual([500])
    expect(stub.calls.filter(call => call.url.endsWith('/api/stream/event'))).toHaveLength(2)
    expect(report).toMatchObject({ reason: 'finished', gameId: 'g9', moves: [] })
    expect(moveUrls(stub)).toEqual([])
  })

  it('shows the engine the Lichess position and posts castling, en passant, and promotion in UCI', async () => {
    const seen: GameState[] = []
    async function oneGame(
      moves: string,
      reply: EngineMove,
      options: { wtime?: number; btime?: number; color?: 'white' | 'black' } = {},
    ) {
      const color = options.color ?? 'white'
      const stub = new LichessStub()
      stub.eventStreams = [{ lines: [gameStart('g1', color)] }]
      stub.gameStreams = [{
        lines: [
          fullGame({
            moves,
            wtime: options.wtime ?? 10_000,
            btime: options.btime ?? 10_000,
            whiteId: color === 'white' ? 'mybot' : 'opponent',
            blackId: color === 'black' ? 'mybot' : 'opponent',
          }),
          gameState(`${moves} done`, 'mate'),
        ],
      }]
      await play(stub, {
        playMove: async (state) => {
          seen.push(state)
          return reply
        },
      })
      return moveUrls(stub)
    }

    const castled = await oneGame('e2e4 e7e5 g1f3 b8c6 f1c4 g8f6', { from: 'e1', to: 'g1' })
    expect(getPieceAtSquare(seen[0].board, 'e1')).toMatchObject({ type: 'king', color: 'white' })
    expect(getPieceAtSquare(seen[0].board, 'f3')).toMatchObject({ type: 'knight', color: 'white' })
    expect(getPieceAtSquare(seen[0].board, 'c4')).toMatchObject({ type: 'bishop', color: 'white' })
    expect(castled).toEqual(['http://lichess.test/api/bot/game/g1/move/e1g1'])

    const captured = await oneGame('e2e4 a7a6 e4e5 d7d5', { from: 'e5', to: 'd6' })
    expect(seen[1].enPassantTarget).toBe('d6')
    expect(captured).toEqual(['http://lichess.test/api/bot/game/g1/move/e5d6'])

    const promoted = await oneGame(
      'h2h4 h7h5 g2g4 h5g4 h4h5 g4g3 h5h6 g3g2 h6h7',
      { from: 'g2', to: 'h1', promotion: 'queen' },
      { wtime: 1_000, btime: 8_000, color: 'black' },
    )
    expect(getPieceAtSquare(seen[2].board, 'g2')).toMatchObject({ type: 'pawn', color: 'black' })
    expect(seen[2].currentPlayer).toBe('black')
    expect(promoted).toEqual(['http://lichess.test/api/bot/game/g1/move/g2h1q'])
  })

  it('uses the black clock when the account is black, including when the start event says white', async () => {
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [{
      lines: [
        fullGame({ moves: 'e2e4', wtime: 1_000, btime: 8_000, whiteId: 'opponent', blackId: 'MyBot' }),
        gameState('e2e4 e7e5', 'resign'),
      ],
    }]
    const budgets: number[] = []
    const { report } = await play(stub, {
      playMove: async (_state, thinkMs) => {
        budgets.push(thinkMs)
        return { from: 'e7', to: 'e5' }
      },
    })
    expect(budgets).toEqual([8_000 - 200 - 100])
    expect(report).toMatchObject({ reason: 'finished', moves: ['e7e5'] })
  })

  it('counts a turn as late when thinking and the POST overrun the remaining clock', async () => {
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [{ lines: [fullGame({ wtime: 300, btime: 300 }), gameState('e2e4', 'mate', 0, 300)] }]
    let clock = 10_000
    stub.onRoundTrip = () => { clock += 50 }
    const { report } = await play(stub, {
      now: () => clock,
      playMove: async (_state, thinkMs) => {
        expect(thinkMs).toBe(0)
        clock += 400
        return { from: 'e2', to: 'e4' }
      },
    })
    expect(report).toMatchObject({ reason: 'finished', moves: ['e2e4'], lateMoves: 1 })
  })

  it('reconnects the game stream without posting the same position twice', async () => {
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [
      { lines: [fullGame({})] },
      { lines: [gameState(''), gameState('e2e4', 'mate')] },
    ]
    const slept: number[] = []
    const { report } = await play(stub, { sleep: async (ms) => { slept.push(ms) } })
    expect(slept).toEqual([500])
    expect(moveUrls(stub)).toEqual(['http://lichess.test/api/bot/game/g1/move/e2e4'])
    expect(report).toMatchObject({ reason: 'finished', moves: ['e2e4'] })
  })

  it('stops on a position it cannot replay and does not post', async () => {
    async function stop(lines: unknown[]) {
      const stub = new LichessStub()
      stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
      stub.gameStreams = [{ lines }]
      const { report } = await play(stub)
      expect(moveUrls(stub)).toEqual([])
      return report
    }

    expect(await stop([fullGame({ moves: 'e2e5' })])).toMatchObject({ reason: 'sync', gameId: 'g1' })
    expect(await stop([fullGame({
      initialFen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
    })])).toMatchObject({ reason: 'sync' })
    expect(await stop([fullGame({ whiteId: 'a', blackId: 'b' })])).toMatchObject({ reason: 'sync' })
  })

  it('stops without posting when the engine has no move, and does not log the failure', async () => {
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [{ lines: [fullGame({})] }]
    const quiet = await play(stub, { playMove: async () => null })
    expect(quiet.report).toMatchObject({ reason: 'no-move', moves: [] })
    expect(moveUrls(stub)).toEqual([])

    const thrown = new LichessStub()
    thrown.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    thrown.gameStreams = [{ lines: [fullGame({})] }]
    const failed = await play(thrown, {
      playMove: async () => { throw new Error(TOKEN) },
    })
    expect(failed.report).toMatchObject({ reason: 'no-move' })
    expect(failed.logs.join('\n')).not.toContain(TOKEN)
  })

  it('sends a rejected move again and does not count the failure, and treats a missing game as finished', async () => {
    const failed = new LichessStub()
    failed.moveError = new Error('reset')
    failed.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    failed.gameStreams = [{ lines: [fullGame({}), gameState(''), gameState('e2e4', 'mate')] }]
    const failedRun = await play(failed)
    expect(moveUrls(failed)).toEqual([
      'http://lichess.test/api/bot/game/g1/move/e2e4',
      'http://lichess.test/api/bot/game/g1/move/e2e4',
    ])
    expect(failedRun.report).toMatchObject({ reason: 'finished', moves: ['e2e4'] })
    expect(failedRun.logs.join('\n')).not.toContain(TOKEN)
    expect(failedRun.logs.join('\n')).not.toContain('submitted e2e4\nsubmitted e2e4')

    const missing = new LichessStub()
    missing.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    missing.gameStreams = [{ status: 404 }]
    expect((await play(missing)).report).toMatchObject({ reason: 'finished', gameId: 'g1', moves: [] })
  })

  it('stops when Lichess rejects the token, and retries an accept that failed on the network', async () => {
    const denied = new LichessStub()
    denied.eventStreams = [{ status: 401 }]
    const deniedRun = await play(denied)
    expect(deniedRun.report).toEqual({ reason: 'unauthorized' })
    expect(denied.calls).toHaveLength(1)
    expect(deniedRun.logs.join('\n')).not.toContain(TOKEN)

    const forbidden = new LichessStub()
    forbidden.acceptStatus = 403
    forbidden.eventStreams = [{ lines: [challenge('c1', 'rapid', 'standard')] }]
    expect((await play(forbidden)).report).toEqual({ reason: 'unauthorized' })

    const retry = new LichessStub()
    retry.acceptError = new Error('reset')
    retry.eventStreams = [{ lines: [challenge('c1', 'rapid', 'standard'), challenge('c1', 'rapid', 'standard'), gameStart('g1', 'white')] }]
    retry.gameStreams = [{ lines: [fullGame({ status: 'mate' })] }]
    const retried = await play(retry)
    expect(retry.calls.filter(call => call.url.endsWith('/accept'))).toHaveLength(2)
    expect(retried.report).toMatchObject({ reason: 'finished', moves: [] })
  })

  it('keeps playing a repetition Lichess has not ended', async () => {
    const repeated = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [{ lines: [fullGame({ moves: repeated }), gameState(`${repeated} e2e4`, 'mate')] }]
    const first = await play(stub, { playMove: async () => ({ from: 'e2', to: 'e4' }) })
    expect(moveUrls(stub)).toEqual(['http://lichess.test/api/bot/game/g1/move/e2e4'])
    expect(first.report).toMatchObject({ reason: 'finished', moves: ['e2e4'] })

    const continued = new LichessStub()
    const after = `${repeated} g1f3`
    continued.eventStreams = [{ lines: [gameStart('g1', 'black')] }]
    continued.gameStreams = [{
      lines: [
        fullGame({ moves: after, whiteId: 'opponent', blackId: 'mybot' }),
        gameState(`${after} g8f6`, 'mate'),
      ],
    }]
    const second = await play(continued, { playMove: async () => ({ from: 'g8', to: 'f6' }) })
    expect(moveUrls(continued)).toEqual(['http://lichess.test/api/bot/game/g1/move/g8f6'])
    expect(second.report).toMatchObject({ reason: 'finished', moves: ['g8f6'] })
  })

  it('does not post a move after the run is aborted', async () => {
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [{ lines: [fullGame({})] }]
    const controller = new AbortController()
    const { report } = await play(stub, {
      signal: controller.signal,
      playMove: async () => {
        controller.abort()
        return { from: 'e2', to: 'e4' }
      },
    })
    expect(report).toEqual({ reason: 'aborted' })
    expect(moveUrls(stub)).toEqual([])
  })

  it('stops when aborted before the stream or during the reconnect wait', async () => {
    const idle = new LichessStub()
    const aborted = new AbortController()
    aborted.abort()
    const early = await play(idle, { signal: aborted.signal })
    expect(early.report).toEqual({ reason: 'aborted' })
    expect(idle.calls).toHaveLength(0)

    const waiting = new LichessStub()
    waiting.eventStreams = [{ lines: [] }]
    const later = new AbortController()
    const during = await play(waiting, {
      signal: later.signal,
      sleep: async () => { later.abort() },
    })
    expect(during.report).toEqual({ reason: 'aborted' })
    expect(waiting.calls.filter(call => call.url.endsWith('/api/stream/event'))).toHaveLength(1)
  })

  it('sends the token to lichess.org when no other host is configured', async () => {
    let seen = ''
    const report = await runLichessBot({
      env: { LICHESS_TOKEN: TOKEN, LICHESS_BOT_ID: 'mybot' },
      fetch: async (url) => {
        seen = url
        return { ok: false, status: 401, body: null, text: async () => '' }
      },
    })
    expect(seen).toBe('https://lichess.org/api/stream/event')
    expect(report).toEqual({ reason: 'unauthorized' })
  })

  it('asks the chess engine for a legal move from the starting position', async () => {
    resetTranspositionTable()
    resetOpeningBookCache()
    const stub = new LichessStub()
    stub.eventStreams = [{ lines: [gameStart('g1', 'white')] }]
    stub.gameStreams = [{ lines: [fullGame({ wtime: 400, btime: 400 }), gameState('e2e4', 'mate')] }]
    const { report } = await play(stub, { playMove: undefined })
    expect(report.reason).toBe('finished')
    if (report.reason !== 'finished') return
    expect(report.moves).toHaveLength(1)
    const uci = report.moves[0]
    expect(uci).toMatch(/^[a-h][1-8][a-h][1-8][qrbn]?$/)
    const move: EngineMove = uci.length === 5
      ? { from: uci.slice(0, 2) as EngineMove['from'], to: uci.slice(2, 4) as EngineMove['to'], promotion: 'queen' }
      : { from: uci.slice(0, 2) as EngineMove['from'], to: uci.slice(2, 4) as EngineMove['to'] }
    expect(isLegalMoveForTurn(initialGameState, move)).toBe(true)
  })
})
