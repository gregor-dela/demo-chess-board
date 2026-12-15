export type PgnMenuAction = 'open' | 'save' | 'export'

export const pgnActionForMenu = (id: string): PgnMenuAction | null => {
  if (id === 'open-pgn') return 'open'
  if (id === 'save-pgn') return 'save'
  if (id === 'export-archive') return 'export'
  return null
}
