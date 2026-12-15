export type FilePort = {
  openText: () => Promise<{ ok: true; text: string } | { ok: false; code: 'cancelled' | 'io' }>
  saveText: (text: string, suggestedName: string) => Promise<{ ok: true; path: string } | { ok: false; code: 'cancelled' | 'io' }>
  exportArchive: () => Promise<{ ok: true; path: string } | { ok: false; code: 'cancelled' | 'io' | 'empty' | 'unavailable' }>
}

export type DesktopInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export const isTauriRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const archiveCode = (error: unknown): 'empty' | 'io' => {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'empty') return 'empty'
  return 'io'
}

export const createBrowserFilePort = (doc: Document): FilePort => ({
  openText: () => new Promise((resolve) => {
    const input = doc.createElement('input')
    input.type = 'file'
    input.accept = '.pgn,text/plain'
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) {
        resolve({ ok: false, code: 'cancelled' })
        return
      }
      const reader = new FileReader()
      reader.addEventListener('load', () => resolve({ ok: true, text: String(reader.result ?? '') }))
      reader.addEventListener('error', () => resolve({ ok: false, code: 'io' }))
      reader.readAsText(file)
    })
    input.addEventListener('cancel', () => resolve({ ok: false, code: 'cancelled' }))
    doc.body?.appendChild(input)
    input.click()
  }),
  saveText: async (text, suggestedName) => {
    const blob = new Blob([text], { type: 'application/x-chess-pgn' })
    const url = URL.createObjectURL(blob)
    const anchor = doc.createElement('a')
    anchor.href = url
    anchor.download = suggestedName
    doc.body?.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    return { ok: true, path: suggestedName }
  },
  exportArchive: async () => ({ ok: false, code: 'unavailable' }),
})

export const createDesktopFilePort = (invoke: DesktopInvoke): FilePort => ({
  openText: async () => {
    try {
      const text = await invoke('open_pgn')
      if (typeof text !== 'string') return { ok: false, code: 'cancelled' }
      return { ok: true, text }
    } catch {
      return { ok: false, code: 'io' }
    }
  },
  saveText: async (text, suggestedName) => {
    try {
      const path = await invoke('save_pgn', { text, suggestedName })
      if (typeof path !== 'string') return { ok: false, code: 'cancelled' }
      return { ok: true, path }
    } catch {
      return { ok: false, code: 'io' }
    }
  },
  exportArchive: async () => {
    try {
      const path = await invoke('export_archive')
      if (typeof path !== 'string') return { ok: false, code: 'cancelled' }
      return { ok: true, path }
    } catch (error) {
      return { ok: false, code: archiveCode(error) }
    }
  },
})
