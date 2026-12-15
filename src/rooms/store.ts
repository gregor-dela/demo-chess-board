import type { ArchivedGame, RoomRecord } from './types'

interface Transaction<T> {
  record?: RoomRecord
  game?: ArchivedGame
  result: T
}

/**
 * Serializes changes for one room code. Callers queue before the first await,
 * so two joins or two moves cannot claim the same seat or revision.
 */
export class RoomStore {
  private readonly rooms = new Map<string, RoomRecord>()
  private readonly tails = new Map<string, Promise<void>>()
  private readonly games = new Map<string, ArchivedGame>()
  private readonly gameByRoom = new Map<string, string>()

  get(code: string): RoomRecord | undefined {
    return this.rooms.get(code)
  }

  gameForRoom(code: string): boolean {
    return this.gameByRoom.has(code)
  }

  getGame(id: string): ArchivedGame | undefined {
    return this.games.get(id)
  }

  listGames(playerId: string, limit: number): ArchivedGame[] {
    return [...this.games.values()]
      .filter((game) => game.whiteId === playerId || game.blackId === playerId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
      .slice(0, limit)
  }

  putGame(code: string, game: ArchivedGame): void {
    if (this.gameByRoom.has(code)) return
    this.games.set(game.id, game)
    this.gameByRoom.set(code, game.id)
  }

  transact<T>(
    code: string,
    fn: (current: RoomRecord | undefined) => Promise<Transaction<T>> | Transaction<T>,
  ): Promise<T> {
    const previous = this.tails.get(code) ?? Promise.resolve()
    const run = previous.then(async () => {
      const current = this.rooms.get(code)
      const snapshot = current ? structuredClone(current) : undefined
      const outcome = await fn(snapshot)
      if (outcome.record) this.rooms.set(code, outcome.record)
      if (outcome.game) this.putGame(code, outcome.game)
      return outcome.result
    })
    this.tails.set(code, run.then(() => undefined, () => undefined))
    return run
  }
}
