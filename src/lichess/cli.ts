import { runLichessBot, type LichessFetch } from './bot'

const controller = new AbortController()
const host = readHost(Reflect.get(globalThis, 'process'))
host.listen(() => controller.abort())

const report = await runLichessBot({
  env: host.env,
  fetch: fetchFromHost(),
  signal: controller.signal,
  log: (line) => console.log(line),
})

if (report.reason === 'config') {
  console.error(`Set ${report.missing.join(' and ')} in the environment. Do not commit the token.`)
}
host.exit(report.reason === 'finished' ? 0 : 1)

function readHost(value: unknown): {
  env: Record<string, string | undefined>
  listen(abort: () => void): void
  exit(code: number): void
} {
  const env: Record<string, string | undefined> = {}
  if (isRecord(value) && isRecord(value.env)) {
    for (const [key, entry] of Object.entries(value.env)) {
      if (typeof entry === 'string') env[key] = entry
    }
  }
  return {
    env,
    listen(abort) {
      if (!isRecord(value) || typeof value.on !== 'function') return
      value.on.call(value, 'SIGINT', abort)
    },
    exit(code) {
      if (isRecord(value)) Reflect.set(value, 'exitCode', code)
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function fetchFromHost(): LichessFetch {
  return async (url, init) => {
    const response = await fetch(url, init)
    return {
      ok: response.ok,
      status: response.status,
      body: response.body,
      text: () => response.text(),
    }
  }
}
