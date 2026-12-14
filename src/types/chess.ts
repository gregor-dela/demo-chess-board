// Core game types
export type PieceType = 'pawn' | 'rook' | 'knight' | 'bishop' | 'queen' | 'king';
export type PromotionPiece = Exclude<PieceType, 'king' | 'pawn'>;
export type PieceColor = 'white' | 'black';
export type File = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
export type Rank = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
export type Square = `${File}${Rank}`; // e.g., 'e4', 'a1'
export interface EngineMove {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
}
export type GameStatus = 'active' | 'check' | 'checkmate' | 'stalemate' | 'draw';
export type BoardOrientation = 'whiteBottom' | 'blackBottom';
export type GameMode = 'pvp' | 'pvai';
// Barvna tema šahovnice (issue #11).
export type BoardTheme = 'classic' | 'emerald' | 'ocean' | 'amethyst' | 'slate';

// Piece interface
export interface ChessPiece {
  type: PieceType;
  color: PieceColor;
  hasMoved: boolean;
}

// Castling rights
export interface CastlingRights {
  white: { kingSide: boolean; queenSide: boolean };
  black: { kingSide: boolean; queenSide: boolean };
}

// Move interface
export interface Move {
  from: Square;
  to: Square;
  piece: ChessPiece;
  notation: string;
  timestamp: Date;
  captured?: ChessPiece;
  // State before the move (for correct undo)
  prevHasMoved: boolean;
  prevCapturedHasMoved?: boolean;
  prevCastlingRights: CastlingRights;
  // En passant tracking
  isEnPassant?: boolean;
  enPassantCaptureSquare?: Square; // Square where captured pawn was located
  prevEnPassantTarget?: Square | null; // Previous en passant target for undo
  // Promotion tracking
  promotion?: PieceType;
  // Draw tracking
  prevHalfMoveClock?: number;
  prevPositionCounts?: Record<string, number>;
}

// Board state (8x8 array)
export type Board = (ChessPiece | null)[][];

// Game state interface
export interface PendingPromotion {
  from: Square;
  to: Square;
  color: PieceColor;
}

// Vnaprej nastavljena poteza med razmišljanjem AI (premove).
export interface Premove {
  from: Square;
  to: Square;
  pieceType: PieceType;
  color: PieceColor; // barva človeka, ki je nastavil premove
}

// Zadnji dogodek premove za dostopno (aria-live) najavo.
export type PremoveNotice = 'set' | 'cancelled' | 'discarded' | 'played';

// Sedem obveznih PGN oznak, brez rezultata (ta se izračuna iz pozicije).
export interface PgnHeaders {
  event: string;
  site: string;
  date: string;
  round: string;
  white: string;
  black: string;
}

export const DEFAULT_PGN_HEADERS: PgnHeaders = {
  event: '?',
  site: '?',
  date: '????.??.??',
  round: '?',
  white: '?',
  black: '?',
};

// Pozicija, ki jo uvoz PGN zamenja v trenutni partiji.
export interface LoadedGame {
  board: Board;
  currentPlayer: PieceColor;
  moveHistory: Move[];
  gameStatus: GameStatus;
  isInCheck: boolean;
  castlingRights: CastlingRights;
  enPassantTarget: Square | null;
  halfMoveClock: number;
  positionCounts: Record<string, number>;
  pgnHeaders: PgnHeaders;
  startFen: string | null;
  startFullMove: number;
}

// Predogled poteze iz zgodovine (issue #13): ob hoveru/fokusu vrstice zgodovine
// se izvorno in ciljno polje označita na plošči.
export interface MovePreview {
  from: Square;
  to: Square;
}

// Napredek iskanja AI (issue #14): en zapis na vsako dokončano globino.
export interface AiProgress {
  // 'book' = otvoritvena knjižnica, 'search' = alpha-beta iskanje, 'fallback' = zakonita poteza ob izteku časa pred globino 1
  source: 'book' | 'search' | 'fallback';
  // Trenutno dokončana globina (pri 'book' je 0) in ciljna globina iz nastavitev.
  depth: number;
  maxDepth: number;
  // Ocena pozicije v centipawnih z vidika BELIH (pozitivno = bolje za belega).
  scoreCp: number;
  // Principal variation kot zaporedje koordinatnih potez (npr. e2e4, e7e5 …).
  pv: EngineMove[];
  elapsedMs: number;
  timeBudgetMs: number;
  // Najboljša poteza, znana po tej globini.
  bestMove: EngineMove | null;
}

export interface GameState {
  board: Board;
  currentPlayer: PieceColor;
  moveHistory: Move[];
  redoHistory: Move[];
  // Število polpotez (1 ali 2), odstranjenih ob vsakem uporabniškem Undo, za atomarni Redo.
  redoGroups: Array<1 | 2>;
  gameStatus: GameStatus;
  selectedSquare: Square | null;
  validMoves: Square[];
  isInCheck: boolean;
  castlingRights: CastlingRights;
  enPassantTarget: Square | null; // Target square for en passant capture
  pendingPromotion: PendingPromotion | null;
  orientation: BoardOrientation;
  halfMoveClock: number;
  positionCounts: Record<string, number>;
  mode: GameMode;
  aiSettings: {
    aiPlays: PieceColor;
    depth?: number;
    moveTimeMs?: number;
    autoAnalyze?: boolean;
    style?: 'aggressive' | 'positional' | 'balanced';
  };
  aiThinking: boolean;
  // Zadnji znani napredek iskanja AI; null, ko AI ne razmišlja.
  aiProgress: AiProgress | null;
  // Monotoni števec AI revizij; vsaka neveljavnost pozicije/nastavitev ga poveča.
  aiRevision: number;
  // Sporočilo o napaki trenutne AI poteze; blokira samodejne ponovne poskuse do izrecnega Retry.
  aiError: string | null;
  // Izbrana barvna tema šahovnice (issue #11).
  boardTheme: BoardTheme;
  // Vnaprej nastavljena poteza (premove); null, ko je ni.
  premove: Premove | null;
  // Zadnji dogodek premove za aria-live najavo; null, ko ni nič novega.
  premoveNotice: PremoveNotice | null;
  // Oznake PGN za izvoz. Rezultat ni shranjen, ker sledi statusu partije.
  pgnHeaders: PgnHeaders;
  // Začetni FEN, kadar partija ni začela iz standardne postavitve. null pomeni standard.
  startFen: string | null;
  // Številka polne poteze prve polpoteze v datoteki.
  startFullMove: number;
}

// Component props interfaces
export interface ChessBoardProps {
  gameState: GameState;
  // Poteza, ki se trenutno predogleduje (hover/fokus vrstice v zgodovini); null, ko ni predogleda.
  previewMove?: MovePreview | null;
  onSquareClick: (square: Square) => void;
  onPieceDrop: (from: Square, to: Square) => void;
  onDeselect: () => void;
}

export interface ChessPieceProps {
  piece: ChessPiece;
  square: Square;
  isSelected: boolean;
  isValidMove: boolean;
  onDragStart: (square: Square) => void;
  onDragEnd: () => void;
}

export interface GameControlsProps {
  gameState: GameState;
  onResetGame: () => void;
  onUndoMove: () => void;
  onRedoMove: () => void;
  onToggleOrientation: () => void;
  onToggleMode: () => void;
  onSetAiSettings: (settings: Partial<NonNullable<GameState['aiSettings']>>) => void;
  onPreviewMove: (move: MovePreview | null) => void;
  onSetBoardTheme: (theme: BoardTheme) => void;
  onRetryAI: () => void;
  onCancelPremove?: () => void;
  onLoadGame?: (game: LoadedGame) => void;
}


// Chess logic utility types
export interface MoveValidationResult {
  isValid: boolean;
  reason?: string;
  wouldBeInCheck?: boolean;
}

export interface SquareInfo {
  file: string; // a-h
  rank: number; // 1-8
  color: 'light' | 'dark';
  coordinates: [number, number]; // [row, col] in array
}

// State management actions
export type GameAction = 
  | { type: 'SELECT_SQUARE'; square: Square; timestamp: Date }
  | { type: 'DESELECT_SQUARE' }
  | { type: 'MAKE_MOVE'; from: Square; to: Square; timestamp: Date }
  | { type: 'AI_MOVE'; revision: number; move: EngineMove; timestamp: Date }
  | { type: 'REQUEST_PROMOTION'; from: Square; to: Square; color: PieceColor }
  | { type: 'COMPLETE_PROMOTION'; piece: PromotionPiece; timestamp: Date }
  | { type: 'CANCEL_PROMOTION' }
  | { type: 'CLEAR_PREMOVE' }
  | { type: 'RESET_GAME' }
  | { type: 'UNDO_MOVE' }
  | { type: 'REDO_MOVE' }
  | { type: 'SET_VALID_MOVES'; moves: Square[] }
  | { type: 'UPDATE_GAME_STATUS'; status: GameStatus }
  | { type: 'SET_AI_THINKING'; value: boolean; revision: number }
  | { type: 'SET_AI_PROGRESS'; progress: AiProgress | null; revision: number }
  | { type: 'AI_FAILED'; revision: number; message: string }
  | { type: 'RETRY_AI' }
  | { type: 'SET_BOARD_THEME'; theme: BoardTheme }
  | { type: 'LOAD_GAME'; game: LoadedGame }
  | { type: 'TOGGLE_ORIENTATION' }
  | { type: 'TOGGLE_MODE' }
  | { type: 'SET_AI_SETTINGS'; settings: Partial<NonNullable<GameState['aiSettings']>> };
  
