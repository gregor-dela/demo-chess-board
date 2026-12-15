# Chess Game

[![codecov](https://codecov.io/gh/nexusdrugi/demo-chess-board/branch/main/graph/badge.svg)](https://codecov.io/gh/nexusdrugi/demo-chess-board)

A fully functional chess game built with React, TypeScript, and Tailwind CSS. Features a complete chess implementation with proper piece movement validation, drag-and-drop functionality, and an intuitive user interface.

## Features

- **Complete Chess Implementation**: All standard chess pieces with proper movement rules
- **Drag & Drop Interface**: Intuitive piece movement using mouse drag and drop with immediately responsive selection (a mouse press on your piece selects it and reveals its legal moves right away); touch-friendly tap-to-select and tap-to-move
- **Keyboard-Only Play**: Navigate squares with Tab/Shift+Tab; press Enter/Space to select a piece and to confirm a move
- **Accessible UI**: Chess board announced to assistive tech (board role=group; squares role=button with accessible names like "e2 white pawn"); live game status announcements via role=status; focus-visible outlines and disabled states
- **Move Validation**: Comprehensive validation for all piece types, with illegal moves filtered so your king is never left in check:
  - Pawn moves
  - Rook, Bishop, Queen linear movements
  - Knight L-shaped moves
  - King single-square moves
  - Castling moves (king-side and queen-side)
- **Endgame Detection**:
  - Automatic detection of checkmate, stalemate, and draw (threefold repetition, 50-move rule)
  - "Check!" warning while the game is active
- **Move Notation**: Move history uses Standard Algebraic Notation (SAN) with disambiguation, captures, castling, and check/checkmate indicators
- **Visual Feedback**: 
  - Highlighted selected pieces
  - Valid move indicators
  - Last move highlights
  - Move preview: hovering or focusing a row in the move history highlights that move's from/to squares on the board
  - Chess board with alternating square colors, with five selectable color themes (Classic, Emerald, Ocean, Amethyst, Slate)
- **Game Controls**:
  - Prominent Reset button with confirmation dialog
  - Undo and redo, including after game end. When the AI has replied, undo removes both your move and its reply. Redo restores the recorded moves together.
  - Mode toggle (Human vs Human or Human vs AI) with AI thinking indicator and live search progress (depth, eval, PV line, elapsed time)
  - Move history rows are focusable buttons; hover or keyboard focus previews the move on the board
  - Board orientation toggle (flip board)
  - Board theme picker (light/dark square colors; the chosen theme is kept when resetting the game)
- **Game State Management**: Turn-based gameplay with proper state tracking
- **Responsive Design**: Clean, modern UI that works on different screen sizes

## Technology Stack

- **React 18** - Modern React with hooks
- **TypeScript** - Type-safe development
- **Vite** - Fast build tool and development server
- **Tailwind CSS** - Utility-first CSS framework

## Getting Started

### Prerequisites

- Node.js (version 16 or higher)
- npm or yarn package manager

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd demo-chess-board
```

2. Install dependencies:
```bash
npm install
```

3. Start the development server:
```bash
npm run dev
```

4. Open your browser and navigate to `http://localhost:3000`

### Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint
- `npm run typecheck:tests` - Type-check the test suite (`tsconfig.tests.json`)
- `npm test` - Run tests
- `npm run test:coverage` - Run tests with coverage (text, lcov, html reports in coverage/)
- `npm run bench:chess` - Run the opt-in [search benchmarks](docs/benchmarks/chess-search.md) with one worker
- `npm run lichess:bot` - Run this engine as a Lichess bot for one rapid or classical game

## Lichess bot

The bot is a separate process. It uses the same search as the board. It plays one standard rapid or classical game, then exits. Bullet, blitz, and other variants are declined.

Create a Lichess account that you can turn into a bot. On https://lichess.org/account/oauth/token create a token with the `bot:play` scope. Upgrade that account with `POST https://lichess.org/api/bot/account/upgrade` and the token. The upgrade is permanent.

Put the token and the account id in the environment. Do not commit them, and do not put them in a file in this repository.

```bash
export LICHESS_TOKEN='paste-the-token-here'
export LICHESS_BOT_ID='your-bot-username'
npm run lichess:bot
```

`LICHESS_TOKEN` is the bot token. `LICHESS_BOT_ID` is the Lichess account id, the username in lowercase. From another account, challenge this bot to a standard rapid or classical game.

Before each move, the process keeps 200 ms for the request and 100 ms of margin out of the remaining clock. After a move it uses the measured request time instead of 200 ms. In check, the search limit is reduced so the engine's longer check budget still fits in that clock. The whole turn, including the request, is compared with the clock that remained when the position arrived. If the event stream drops, the process connects again. A rejected move is sent again when that position is still current. The process keeps playing while Lichess says the game is going, including when a draw can be claimed. It stops when Lichess ends the game, or on checkmate, stalemate, or insufficient material. Requests use the header `User-Agent: demo-chess-board` and are not followed across redirects. The process exits 0 when the game finishes, and 1 otherwise. Optional `LICHESS_BASE_URL` replaces https://lichess.org. The token is sent to that host.

## Testing and Coverage

- Run tests: `npm test`
- Type-check tests: `npm run typecheck:tests`
- Coverage: `npm run test:coverage`
- Reports: generated under `coverage/` (text summary in terminal; HTML report at `coverage/index.html`)
- Thresholds: statements ≥ 95%, lines ≥ 95%, functions ≥ 95%, branches ≥ 90% (enforced via vitest.config.ts)
- A11y: jest-axe integrated for basic accessibility checks in UI tests
- CI: GitHub Actions runs lint, test type-checking, tests with coverage, and production build across Node 18.x and 20.x

## Git Hooks

- Pre-commit hook (Husky) runs lint and a quick subset of tests
- If hooks aren’t installed locally, run: `npm run prepare`

## Project Structure

```
src/
├── components/              # React components
│   ├── ChessBoard.tsx       # Main chess board component
│   ├── ChessSquare.tsx      # Individual square component
│   ├── ChessPiece.tsx       # Chess piece component
│   ├── GameControls.tsx     # Game control buttons
│   ├── ConfirmationDialog.tsx # Reusable confirmation modal (used for Reset)
│   ├── ErrorBoundary.tsx    # UI error boundary wrapper
│   └── PromotionDialog.tsx  # Accessible pawn promotion selection dialog
├── engine/                  # AI engine (opening book, search, evaluation)
├── hooks/                   # Custom React hooks
│   └── useChessGame.ts      # Main game logic hook and reducer
├── test/                    # Test setup and utilities
├── utils/                   # Utility functions
│   ├── chessUtils.ts        # Chess helper functions (notation, castling rights, etc.)
│   └── moveValidation.ts    # Move validation logic (legal moves, check, mate, stalemate)
├── types/                   # TypeScript type definitions
│   ├── chess.ts             # Chess-related types
│   └── ui.ts                # UI-related types
├── App.tsx                  # Main application component
├── components/ChessGame.tsx # Container composing board, controls, and dialogs
└── main.tsx                 # Application entry point
```

## How to Play

1. **Select a Piece**: Click, tap, or focus a square and press Enter/Space (white moves first)
2. **Move the Piece**: 
   - **Click Method**: Click on a valid destination square
   - **Drag & Drop**: Drag the piece to a valid destination square
   - **Touch**: Tap a piece, then tap a valid destination square
   - **Keyboard**: Focus the destination square and press Enter/Space to confirm
3. **Valid Moves**: Valid destination squares are highlighted when a piece is selected
4. **Castling**: 
   - **King-side Castling**: Move the king two squares toward the rook on the king's side
   - **Queen-side Castling**: Move the king two squares toward the rook on the queen's side
   - **Requirements**: King and rook must not have moved, no pieces between them, king not in check, and king doesn't move through or into check
5. **Turn System**: Players alternate turns (white moves first)
6. **Game controls** let you reset the game, undo or redo a turn, switch modes and flip the board. If the engine cannot finish a turn, choose **Retry AI move** to try again.
7. **Promotion** lets you choose a queen, rook, bishop or knight when your pawn reaches the back rank. Press Enter or Space to activate the focused button, or Escape to cancel. AI moves and premoves promote to queens automatically.
8. **Premoves** let you queue one move while the AI thinks. Press Escape on the board to cancel. The move plays only if it is legal after the AI reply.

## Game Rules Implemented

- Standard chess piece movements
- Turn-based gameplay
- Move validation that prevents leaving your king in check
- Check alert while active and automatic endgame detection (checkmate, stalemate, draw)
- Automatic draws at three occurrences of the same position or 100 half-moves without a pawn move or capture. Checkmate takes precedence.
- Piece capture mechanics
- Castling moves (king-side and queen-side)
- En passant capture (with SAN "e.p." notation)
- Pawn promotion with accessible dialog and SAN notation (e.g., e8=Q)
- Visual feedback for valid moves and last move

## Future Enhancements

Potential features that could be added:
- Enhanced game notation and export
- Online multiplayer

## Accessibility

- Board semantics: role=group with accessible name "Chess board"
- Squares: role=button with accessible names (e.g., "e2 white pawn", "e4 empty"); focusable; Enter/Space to select/move
- Live status: role=status with aria-live=polite announces active/check/checkmate/stalemate changes
- Touch support: tap-to-select, tap-to-move

## Contributing

Feel free to submit issues and enhancement requests!

## License

This project is open source and available under the [MIT License](LICENSE).
