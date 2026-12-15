import { useCallback, useEffect, useState } from 'react'
import { GameAction, GameState } from '../types/chess'
import { exportPgn, loadPgn } from '../utils/pgn'
import { FilePort, isTauriRuntime } from '../shell/files'
import { pgnActionForMenu } from '../shell/menu'

export interface PgnNotice {
  code: string
  text: string
}

const NOTICE: Record<string, string> = {
  'illegal-move': 'That file has a move this board cannot play.',
  empty: 'The PGN file is empty.',
  'unsupported-start': 'Only games that start from the standard position can be opened.',
  io: 'The file could not be read or written.',
  unavailable: 'Export archive is available in the desktop app.',
}

const noticeFor = (code: string): PgnNotice | null => {
  const text = NOTICE[code]
  return text ? { code, text } : null
}

export const usePgnActions = (
  gameState: GameState,
  dispatch: (action: GameAction) => void,
  port: FilePort,
  menuSubscribe: ((handler: (id: string) => void) => () => void) | undefined,
  beforeLoad: () => void,
) => {
  const [notice, setNotice] = useState<PgnNotice | null>(null)

  const openPgn = useCallback(async () => {
    const opened = await port.openText()
    if (!opened.ok) {
      setNotice(opened.code === 'cancelled' ? null : noticeFor(opened.code))
      return
    }
    const loaded = loadPgn(opened.text)
    if (!loaded.ok) {
      setNotice(noticeFor(loaded.failure.code))
      return
    }
    beforeLoad()
    dispatch({ type: 'REPLACE_POSITION', position: loaded.position })
    setNotice(null)
  }, [beforeLoad, dispatch, port])

  const savePgn = useCallback(async () => {
    const saved = await port.saveText(exportPgn(gameState), 'game.pgn')
    setNotice(!saved.ok && saved.code !== 'cancelled' ? noticeFor(saved.code) : null)
  }, [gameState, port])

  const exportArchive = useCallback(async () => {
    const result = await port.exportArchive()
    setNotice(!result.ok && result.code !== 'cancelled' ? noticeFor(result.code) : null)
  }, [port])

  useEffect(() => {
    const onMenu = (id: string) => {
      const action = pgnActionForMenu(id)
      if (action === 'open') void openPgn()
      if (action === 'save') void savePgn()
      if (action === 'export') void exportArchive()
    }
    if (menuSubscribe) return menuSubscribe(onMenu)
    if (!isTauriRuntime()) return undefined
    let stop = () => {}
    let cancelled = false
    void import('../shell/tauriPort').then((mod) => {
      if (cancelled) return
      stop = mod.tauriMenuSubscribe(onMenu)
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [exportArchive, menuSubscribe, openPgn, savePgn])

  return { openPgn, savePgn, exportArchive, pgnNotice: notice }
}
