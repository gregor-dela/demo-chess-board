import { describe, expect, it, vi } from 'vitest'
import { createBrowserFilePort, createDesktopFilePort, isTauriRuntime } from '../files'

describe('createBrowserFilePort', () => {
  it('saves a PGN download whose bytes are the exported text', async () => {
    const anchors: HTMLAnchorElement[] = []
    const blobs: Blob[] = []
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', { writable: true, value: () => '' })
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: () => {} })
    }
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob)
      return 'blob:pgn'
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const doc = {
      createElement: (tag: string) => {
        if (tag === 'a') {
          const anchor = document.createElement('a')
          anchor.click = () => anchors.push(anchor)
          return anchor
        }
        return document.createElement(tag)
      },
    } as unknown as Document

    const port = createBrowserFilePort(doc)
    const saved = await port.saveText('[Event "Demo Chess Board"]\n', 'game.pgn')

    expect(saved).toEqual({ ok: true, path: 'game.pgn' })
    expect(anchors[0]?.download).toBe('game.pgn')
    const savedText = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.addEventListener('load', () => resolve(String(reader.result)))
      reader.readAsText(blobs[0])
    })
    expect(savedText).toBe('[Event "Demo Chess Board"]\n')
  })

  it('reads the chosen file and reports cancel when the dialog closes', async () => {
    const picked: { input: HTMLInputElement | null } = { input: null }
    const doc = {
      createElement: (tag: string) => {
        const element = document.createElement(tag)
        if (tag === 'input') picked.input = element as HTMLInputElement
        return element
      },
    } as unknown as Document

    const port = createBrowserFilePort(doc)
    const pending = port.openText()
    const file = new File(['1. e4 *\n'], 'open.pgn', { type: 'application/x-chess-pgn' })
    Object.defineProperty(picked.input, 'files', { value: [file] })
    picked.input?.dispatchEvent(new Event('change'))
    await expect(pending).resolves.toEqual({ ok: true, text: '1. e4 *\n' })

    const cancelled = port.openText()
    picked.input?.dispatchEvent(new Event('cancel'))
    await expect(cancelled).resolves.toEqual({ ok: false, code: 'cancelled' })
  })

  it('does not build an archive in the browser', async () => {
    const port = createBrowserFilePort(document)
    await expect(port.exportArchive()).resolves.toEqual({ ok: false, code: 'unavailable' })
  })
})

describe('isTauriRuntime', () => {
  it('is false in the browser test window and true when the desktop internals exist', () => {
    expect(isTauriRuntime()).toBe(false)
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} })
    expect(isTauriRuntime()).toBe(true)
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
    expect(isTauriRuntime()).toBe(false)
  })
})

describe('createDesktopFilePort', () => {
  it('maps a cancelled dialog and a saved path', async () => {
    const invoke = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('games/game.pgn')
    const port = createDesktopFilePort(invoke)

    await expect(port.openText()).resolves.toEqual({ ok: false, code: 'cancelled' })
    await expect(port.saveText('1. e4 *\n', 'game.pgn')).resolves.toEqual({ ok: true, path: 'games/game.pgn' })
    expect(invoke).toHaveBeenLastCalledWith('save_pgn', { text: '1. e4 *\n', suggestedName: 'game.pgn' })
  })

  it('passes an empty archive back as empty', async () => {
    const invoke = vi.fn().mockRejectedValue({ code: 'empty' })
    const port = createDesktopFilePort(invoke)
    await expect(port.exportArchive()).resolves.toEqual({ ok: false, code: 'empty' })
    expect(invoke).toHaveBeenCalledWith('export_archive')
  })
})
