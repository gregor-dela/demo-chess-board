import type { RoomRecord } from './types'

interface Transaction<T> {
  record?: RoomRecord
  result: T
}

/**
 * Serializes changes for one room code. Callers queue before the first await,
 * so two joins or two moves cannot claim the same seat or revision.
 */
export class RoomStore {
  private readonly rooms = new Map<string, RoomRecord>()
  private readonly tails = new Map<string, Promise<void>>()

  get(code: string): RoomRecord | undefined {
    return this.rooms.get(code)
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
      return outcome.result
    })
    this.tails.set(code, run.then(() => undefined, () => undefined))
    return run
  }
}
