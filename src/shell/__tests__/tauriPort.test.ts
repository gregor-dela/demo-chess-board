import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
const listen = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}))

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => listen(...args),
}))

import { tauriFilePort, tauriMenuSubscribe } from '../tauriPort'

describe('tauri file port', () => {
  beforeEach(() => {
    invoke.mockReset()
    listen.mockReset()
  })

  it('treats a dismissed open dialog as cancel', async () => {
    invoke.mockResolvedValue(null)
    const port = tauriFilePort()
    await expect(port.openText()).resolves.toEqual({ ok: false, code: 'cancelled' })
    expect(invoke).toHaveBeenCalledWith('open_pgn', undefined)
  })

  it('forwards a menu id to the handler', async () => {
    const handler = vi.fn()
    listen.mockImplementation(async (_event: string, callback: (event: { payload: string }) => void) => {
      callback({ payload: 'save-pgn' })
      return () => {}
    })
    const stop = tauriMenuSubscribe(handler)
    await vi.waitFor(() => expect(handler).toHaveBeenCalledWith('save-pgn'))
    stop()
  })
})
