# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## Project commands

- Setup
  - npm install
  - Requires Node.js 16 or higher (per README)
- Changelog
  - npm run changelog:update
  - npm run changelog:check
- Development server
  - npm run dev
  - Vite server opens browser on http://localhost:3000 (see vite.config.ts)
- Build
  - npm run build
  - Runs TypeScript type-checker (tsc) then Vite build; output in dist with sourcemaps
- Preview production build
  - npm run preview
- Lint
  - npm run lint
  - ESLint runs on . with ts/tsx extensions and max-warnings=0
- Tests
  - npm run typecheck:tests (runs TypeScript type-checker across tests via tsconfig.tests.json)
  - npm test (runs Vitest test suite)
  - npm run test:ui (opens Vitest UI for interactive testing)
  - npm run test:coverage (generates coverage in coverage/ with text, lcov, html; thresholds enforced)
  - npm run test:quick (quick subset used by pre-commit)
  - Coverage thresholds: statements ≥ 95%, functions ≥ 95%, lines ≥ 95%, branches ≥ 90% (enforced in vitest.config.ts)
  - Test files located in src/components/__tests__/, src/hooks/__tests__/, src/utils/__tests__/, and src/engine/__tests__/
  - UI tests cover ChessBoard/ChessSquare/ChessPiece DnD, PromotionDialog, ConfirmationDialog, ErrorBoundary, GameControls (status/actions/integration), board orientation, keyboard-only moves, touch tap-to-move, visual feedback, last-move highlights, and move preview from history (hover/focus)
  - Accessibility tests: jest-axe basic checks; live status regions; keyboard and touch flows

## Testno voden razvoj (TDD)

- Za vsako novo funkcijo ali popravke napak najprej napiši test, ki sprva pade; nato implementiraj kodo in poskrbi, da test uspe.
- Vsaka sprememba vedenja mora biti pokrita s testom (novim ali posodobljenim). PR-ji brez ustreznih testov se ne smejo združiti.
- Ohranite ali povečajte pokritost: `statements ≥ 95%`, `functions ≥ 95%`, `lines ≥ 95%`, `branches ≥ 90%`.
- Pred commitom se poganjajo `lint` in `npm run test:quick`; pred združitvijo poganjaj `npm run typecheck:tests`, `npm test` in `npm run test:coverage`.
- Testi naj bodo locirani v `src/components/__tests__/`, `src/hooks/__tests__/`, `src/utils/__tests__/`, `src/engine/__tests__/`; po potrebi dodaj nove mape.
- Pri regresijah najprej napiši reprodukcijski test in ga pusti padati, dokler napaka ni odpravljena.

## Architecture overview

- Stack and tooling
  - React 18 + TypeScript + Vite + Tailwind CSS
  - Vitest + Testing Library + jest-axe for tests/a11y
  - ESLint configured for TypeScript and react-refresh
  - Vite config: server.port = 3000, open = true; build outputs dist with sourcemaps
  - Tailwind config extends theme with chess-specific colors and fonts
- App composition (top-level flow)
  - src/main.tsx mounts <App />; App renders <ChessGame /> as the main container
  - ChessGame composes:
    - ChessBoard: renders the 8x8 board grid with rank/file labels; supports board orientation; highlights selection, valid moves, last move, and the previewed move (from/to squares of the history row under hover/focus); exposes role=group and squares as role=button with accessible names; applies the selected board theme via CSS variables (--board-light/--board-dark) and a data-board-theme attribute; selects a piece immediately on a left mouse press (pointerdown) for chess.com-like responsiveness; supports keyboard (Enter/Space) and touch tap-to-move
    - GameControls: shows current player, game status (active/check/checkmate/stalemate/draw), mode, AI thinking indicator with live search progress card (depth, eval in cp, PV line in SAN, elapsed time), and move history in SAN as focusable rows that preview the move on hover/focus (onPreviewMove); provides Reset (with confirmation), Undo, Redo, orientation toggle, mode toggle, a board-theme picker (onSetBoardTheme), PGN import (text or `.pgn` file) plus export and download, and a board-photo loader
    - ConfirmationDialog: reusable modal for reset confirmation with keyboard accessibility
    - PromotionDialog: accessible modal for pawn promotion selection (Queen/Rook/Bishop/Knight) with focus trap, keyboard navigation, and Escape to cancel
    - ErrorBoundary: wraps the board grid to handle rendering errors gracefully
- State management and game logic
  - src/hooks/useChessGame.ts encapsulates all game state using useReducer
    - `src/types/chess.ts` defines `GameState` and `GameAction`. Move-producing actions carry the timestamp captured by the hook. History navigation restores the original timestamps and uses `redoGroups` to replay the same one or two plies removed by undo.
    - Workflow: clicks or drops dispatch actions; reducer updates board and history, toggles player; promotion handled via pendingPromotion flow
    - Move preview (issue #13): UI-only state kept outside the reducer (useState in useChessGame) and passed to ChessBoard as a `previewMove` prop, so hovering history rows does not re-render the control panel; cleared when moveHistory changes (move/undo/redo/reset) so it never lags behind history
    - Board theme: SET_BOARD_THEME sets boardTheme; RESET_GAME keeps the chosen theme ({ ...initialGameState, boardTheme: state.boardTheme }) so the user preference survives a new game
    - Tracks castling rights and en passant target based on king/rook/pawn moves
    - Automatically detects and sets checkmate/stalemate/check status after each move and undo/redo
    - Draw detection: threefold repetition + 50-move rule via positionCounts and halfMoveClock
    - In PvAI mode, `useAIManager` streams progress through `computeBestMoveProgressAsync`. The reducer checks the revision and legality of each `AI_MOVE` separately from human input, then revalidates any queued premove. A failed search waits for `RETRY_AI` or a change to the position or settings.
    - Full undo/redo functionality with state restoration
  - src/types/chess.ts defines core types (PieceType, PieceColor, Square, Board, GameState, Move, props interfaces)
  - src/types/ui.ts defines UI component types (ConfirmationDialogProps)
- AI engine
  - src/engine/* implements opening book lookup, evaluation, search (alpha-beta + quiescence), and Zobrist transposition tables
- Board representation and helpers
  - src/utils/chessUtils.ts
    - createInitialBoard(): sets up pieces and pawns with hasMoved = false
    - Square/coordinate conversions, square color, and occupancy checks (own/opponent/empty)
    - getPieceSymbol(): maps type/color to Unicode chess glyphs used by the UI
    - Castling rights management: createInitialCastlingRights(), updateCastlingRightsForMove()
    - Castling rook moves: applyCastlingRookMove(), undoCastlingRookMove()
    - En passant target calculation: computeEnPassantTarget()
    - Input validation: isValidDragData(), sanitizeSquareInput() for robust drag-and-drop
    - Move record + repetition helpers: buildMoveRecord(), generatePositionKey()
    - generateAlgebraicNotation(): creates Standard Algebraic Notation for moves with disambiguation, captures, check/checkmate indicators. On-screen en passant keeps the `e.p.` suffix
 - `src/utils/pgn.ts` imports and exports the main line and the game result. The file writes en passant without `e.p.` A variation is rejected before the current game changes. `src/utils/fen.ts` `loadFen` reads all six FEN fields (halfmove clock and fullmove number included) for the starting position of a replay
 - `src/utils/boardPhoto.ts` reads an upright board photo into a FEN. The caller chooses the side to move and whether black is at the bottom. The position loads through `importPgn`
  - src/utils/boardThemes.ts
    - BOARD_THEMES: five board palettes (classic, emerald, ocean, amethyst, slate) with light/dark colors
    - getBoardThemePalette(id): returns the palette for a theme id, falling back to DEFAULT_BOARD_THEME (classic) for unknown ids
- Move validation and endgame detection
  - src/utils/moveValidation.ts
    - getValidMoves(board, square, piece, castlingRights): delegates to piece-specific generators and filters illegal moves
    - Implements pawn (forward + diagonal captures), rook, knight, bishop, queen, king movement
    - Castling fully implemented: validates all conditions (pieces haven't moved, path clear, safety checks)
    - Check detection fully implemented: isKingInCheck() validates king safety, isMoveLegal() prevents self-check (including en passant capture simulation)
    - Endgame detection: hasAnyLegalMoves() checks for any valid moves, isCheckmate() and isStalemate() determine game end
    - getPawnAttacks(): special function for pawn diagonal attacks used in check detection
    - computeGameStatus() returns active/check/checkmate/stalemate based on position
    - En passant implemented
- Interaction boundaries and DnD
  - ChessPiece sets dataTransfer with a sanitized square on dragstart, uses setDragImage for a sharp drag preview and effectAllowed = 'move'; visual feedback via Tailwind classes
  - ChessSquare handles click selection, onPointerDown (immediate selection of the current player's piece on a left mouse press), and onDrop (from → to) and forwards to useChessGame handlers; supports touch via tap-to-select and tap-to-move; keyboard via Enter/Space/Escape; validates drag data
  - ChessBoard computes square color and pulls piece data from gameState.board; highlights last move; converts the selected boardTheme into the --board-light/--board-dark CSS variables and a data-board-theme attribute
  - ErrorBoundary wraps the board grid to handle rendering errors gracefully
- Styling
  - Tailwind utilities via src/index.css (@layer components) define chess-square and chess-piece classes
  - Board square colors use the CSS variables --board-light/--board-dark (with fallbacks) so the theme can change without a Tailwind rebuild; pressed pieces scale instantly (.chess-square:active .chess-piece)
  - tailwind.config.js defines custom colors: chess-light, chess-dark, highlight-blue, valid-move

## Notes

- Package manager: npm (package-lock.json present)
- Husky pre-commit hook runs lint and npm run test:quick (install via: npm run prepare)
- CI: GitHub Actions runs lint, test type-checking (`npm run typecheck:tests`), tests with coverage (`npm run test:coverage`), and `npm run build` across Node 18.x and 20.x
- README.md includes quickstart (npm install, npm run dev/build/preview/lint) and feature overview
 
## Git smernice

- Pogosto delaj `git commit` po smiselnih, majhnih korakih.
- Sporočila commitov naj bodo jasna, opisna in smiselna.
- PR, ki zaključuje izdajo (issue), mora v telo PR-ja ali v sporočilo commita na `main` zapisati **angleško** ključno besedo za zapiranje, npr. `Closes #10`. GitHub prepozna le angleške oblike (`close(s/d)`, `fix(es/ed)`, `resolve(s/d)`), ne pa slovenskih variant (npr. „Zapira #10"), zato se izdaja ob združitvi sicer ne zapre samodejno.
