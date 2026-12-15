import type { PlayerProfile } from '../ratings/glicko2'
import type { RoomRecord } from './types'

interface Transaction<T> {
  record?: RoomRecord
  profiles?: PlayerProfile[]
  result: T
}

export class RoomStore {
  private readonly rooms = new Map<string, RoomRecord>()
  private readonly profileById = new Map<string, PlayerProfile>()
  private commitQueue: Promise<void> = Promise.resolve()

  get(code: string): RoomRecord | undefined {
    return this.rooms.get(code)
  }

  listProfiles(): PlayerProfile[] {
    return [...this.profileById.values()].map((profile) => structuredClone(profile))
  }

  transact<T>(
    code: string,
    fn: (
      current: RoomRecord | undefined,
      profiles: ReadonlyMap<string, PlayerProfile>,
    ) => Promise<Transaction<T>> | Transaction<T>,
  ): Promise<T> {
    const previous = this.commitQueue
    const run = previous.then(async () => {
      const current = this.rooms.get(code)
      const snapshot = current ? structuredClone(current) : undefined
      const profileSnapshot = new Map(
        [...this.profileById].map(([id, profile]) => [id, structuredClone(profile)]),
      )
      const outcome = await fn(snapshot, profileSnapshot)
      if (outcome.record) this.rooms.set(code, outcome.record)
      if (outcome.profiles) {
        for (const profile of outcome.profiles) this.profileById.set(profile.id, structuredClone(profile))
      }
      return outcome.result
    })
    this.commitQueue = run.then(() => undefined, () => undefined)
    return run
  }
}
