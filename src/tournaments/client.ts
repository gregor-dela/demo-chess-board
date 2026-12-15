import type { TournamentError, TournamentFormat, TournamentResponse, TournamentView, TimeControlId } from './director'

export type TournamentClientError = TournamentError | 'offline'

export type TournamentClientResponse =
  | { ok: true; tournament: TournamentView; token?: string }
  | { ok: false; error: TournamentClientError }

export interface TournamentClient {
  create(input: { format: TournamentFormat; timeControl: TimeControlId; rounds?: number; playerId: string }): Promise<TournamentClientResponse>
  register(input: { id: string; playerId: string; displayName: string }): Promise<TournamentClientResponse>
  start(input: { id: string; token: string }): Promise<TournamentClientResponse>
  read(input: { id: string; token?: string }): Promise<TournamentClientResponse>
  arrive(input: { id: string; token: string }): Promise<TournamentClientResponse>
}

const MESSAGES: Record<TournamentClientError, string> = {
  not_found: 'This tournament does not exist.',
  full: 'Open Tournament is full.',
  conflict: 'That entry was not accepted.',
  bad_request: 'The tournament request was not valid.',
  forbidden: 'Only an organizer can start this tournament.',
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
  const send = async (method: string, url: string, body?: unknown, token?: string): Promise<TournamentClientResponse> => {
    const sendFetch = fetchImpl ?? fetch
    const headers: Record<string, string> = {}
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (token) headers.authorization = `Bearer ${token}`
    try {
      const response = await sendFetch(url, {
        method,
        headers: Object.keys(headers).length > 0 ? headers : undefined,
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
    start: (input) => send('POST', `/api/tournaments/${encodeURIComponent(input.id)}/start`, undefined, input.token),
    read: (input) => send('GET', `/api/tournaments/${encodeURIComponent(input.id)}`, undefined, input.token),
    arrive: (input) => send('POST', `/api/tournaments/${encodeURIComponent(input.id)}/arrive`, undefined, input.token),
  }
}
