import { defineConfig, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { handleRoomHttp } from './src/rooms/http'
import { RoomService } from './src/rooms/service'
import { RoomStore } from './src/rooms/store'
import { handleTournamentHttp } from './src/tournaments/http'
import { TournamentDirector } from './src/tournaments/director'

const roomStore = new RoomStore()
const roomService = new RoomService(roomStore)
const tournaments = new TournamentDirector(roomService)

async function readJsonBody(req: AsyncIterable<Uint8Array | string>): Promise<unknown> {
  const chunks: Uint8Array[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk)
  }
  if (chunks.length === 0) return undefined
  const body = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.length
  }
  return JSON.parse(new TextDecoder().decode(body))
}

function roomsApiPlugin() {
  const handle = async (
    req: { method?: string; url?: string; headers?: Record<string, string | string[] | undefined> } & AsyncIterable<Uint8Array | string>,
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void,
  ) => {
    const url = req.url ?? ''
    if (!url.startsWith('/api/rooms') && !url.startsWith('/api/tournaments')) {
      next()
      return
    }
    try {
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readJsonBody(req)
      const result = url.startsWith('/api/tournaments')
        ? await handleTournamentHttp({ method: req.method, url, body, headers: req.headers }, tournaments, Date.now())
        : await handleRoomHttp({ method: req.method, url, body }, roomService, Date.now())
      res.statusCode = result.status
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(result.body))
    } catch {
      res.statusCode = 400
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ ok: false, error: 'bad_request' }))
    }
  }
  const attach = (server: ViteDevServer) => {
    server.middlewares.use(handle)
  }
  return {
    name: 'play-rooms',
    configureServer: attach,
    configurePreviewServer: attach,
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), roomsApiPlugin()],
  server: {
    port: 3000,
    open: true
  },
  build: {
    outDir: 'dist',
    sourcemap: true
  }
})