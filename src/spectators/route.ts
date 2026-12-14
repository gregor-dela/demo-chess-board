const WATCH_ID = /^[a-z0-9]{8}$/

export function parseWatchRoute(href: string): { gameId: string } | null {
  let url: URL
  try {
    url = new URL(href, 'http://localhost')
  } catch {
    return null
  }
  const gameId = url.pathname.match(/^\/watch\/([^/]+)$/)?.[1]
  if (!gameId || !WATCH_ID.test(gameId)) return null
  return { gameId }
}

export function watchPath(gameId: string): string {
  return `/watch/${gameId}`
}

export function watchUrl(origin: string, gameId: string): string {
  return new URL(watchPath(gameId), origin).toString()
}
