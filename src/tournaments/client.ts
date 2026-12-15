import type { TournamentError, TournamentFormat, TournamentResponse, TournamentView, TimeControlId } from './director'

export type TournamentClientError = TournamentError | 'offline'

export type TournamentClientResponse =
  | { ok: true; tournament: TournamentView }
  | { ok: false; error: TournamentClientError }

export interface TournamentClient {
  create(input: { format: TournamentFormat; timeControl: TimeControlId; rounds?: number }): Promise<TournamentClientResponse>
  register(input: { id: string; playerId: string; displayName: string }): Promise<TournamentClientResponse>
  start(input: { id: string; playerId: string }): Promise<TournamentClientResponse>
  read(input: { id: string; playerId: string }): Promise<TournamentClientResponse>
}

const MESSAGES: Record<TournamentClientError, string> = {
  not_found: 'This tournament does not exist.',
  full: 'Open Tournament is full.',
  conflict: 'That entry was not accepted.',
  bad_request: 'The tournament request was not valid.',
  unavailable: 'The games could not be opened. Try again.',
  offline: 'The tournament server could not be reached.',
}

export function tournamentErrorMessage(error: TournamentClientError): string {
  return MESSAGES[error]
}

function isTournamentResponse(value: unknown): value is TournamentResponse {
  if (!value || typeof value !== 'object' || !('ok' in value) || typeof value.ok !== 'boolean') return false
  if (value.ok) return 'tournament' in value
  return 'error' in value && typeof value.error === 'string'
}

async function readResponse(response: Response): Promise<TournamentClientResponse> {
  try {
    const payload: unknown = await response.json()
    if (!isTournamentResponse(payload)) return { ok: false, error: 'bad_request' }
    return payload
  } catch {
    return { ok: false, error: 'bad_request' }
  }
}

export function createFetchTournamentClient(fetchImpl?: typeof fetch): TournamentClient {
  const send = async (method: string, url: string, body?: unknown): Promise<TournamentClientResponse> => {
    const sendFetch = fetchImpl ?? fetch
    try {
      const response = await sendFetch(url, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return readResponse(response)
    } catch {
      return { ok: false, error: 'offline' }
    }
  }

  return {
    create: (input) => send('POST', '/api/tournaments', input),
    register: (input) => send('POST', `/api/tournaments/${encodeURIComponent(input.id)}/register`, {
      playerId: input.playerId,
      displayName: input.displayName,
    }),
    start: (input) => send('POST', `/api/tournaments/${encodeURIComponent(input.id)}/start`, {
      playerId: input.playerId,
    }),
    read: (input) => send('GET', `/api/tournaments/${encodeURIComponent(input.id)}?${new URLSearchParams({ playerId: input.playerId })}`),
  }
}
