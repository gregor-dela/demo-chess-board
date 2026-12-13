# Chess Correctness and Performance Implementation Plan

**Implementation status** — Tasks 1–22 are implemented. The checklists below preserve the original plan, including the experiments and expected failures. See [verification](#implementation-verification) for the results and deviations. The [conditional work](#conditional-work) remains separate.

**Goal** — Finish AI turns reliably, preserve legal game history, correct search results and make the search respect its displayed budget.

**Architecture** — The reducer owns move legality and replay. Each AI request belongs to a game revision, and the worker returns a complete move that the reducer can validate without touching the player's selection. Search uses the same position transitions as play, with a separate clock for computation and explicit rules for cached scores.

**Tech stack** — React 18, strict TypeScript, Vite, Web Workers, Vitest, React Testing Library, jsdom and jest-axe. Use the existing npm lockfile.

**Spec** — [Consolidated review and reproductions at 398315e](../../reviews/398315e.md) and [premove behavior](../specs/2026-11-23-premove-design.md). The review supersedes the older design's description of how the AI dispatches moves.

## Implementation verification

The implementation spans `c7f857e` through `ec21b6a`. Review fixes cover [repetition in null moves](../../../src/engine/__tests__/search.nullHistory.test.ts), [attacks through the lone king's former square](../../../src/engine/__tests__/evaluation.escapes.test.ts) and [promotion ownership and invalid worker choices](../../../src/hooks/__tests__/gameReducer.premove.test.ts). Each regression failed before its fix.

- **Local checks after review** — Lint, test type-checking, the production build and 142 quick tests passed on Node 24.19. The full suite and the coverage run each passed 479 tests in 80 files. Coverage reached 98.12% for statements and lines, 99.53% for functions and 92.60% for branches. All seven opt-in benchmarks ran separately.
- **Game replay** — Compared the rules and resulting positions with `12900f3` over 32 games, seeds 42–73, up to 110 plies per game. The starting lines rotated through castling, en passant, promotion and a random opening. All 3,478 moves, including 9 castles, 8 en passant captures and 18 promotions, matched. Undoing and redoing each ply restored the board, history, timestamps and repetition counts. Filtering legal moves for captures, en passant and promotions matched the optimized generator in 43,085 piece checks.
- **Engine** — For 12 positions at depth two, prime the table once above and once below the cold score, then repeat the full-window search. All 24 scores matched the cold result and the returned moves were legal. In all 447,888 placements with nonadjacent kings and a white rook or queen, the evaluator counted exactly the moves available to the lone black king.
- **Production browser checks** — Ran headless Chrome with the real worker and with Worker disabled. Tested a book reply to e4, depth-six settings after a3, both AI colors, reset, undo, redo, flip and history preview. A controlled worker exercised cancellation, settings changes, error recovery and the premove recapture in 1.e4 d5 2.d3 dxe4 3.dxe4. After 1.a4 h5 2.a5 h4 3.a6 h3 4.axb7 hxg2, tested keyboard cancellation, focus return, rook promotion on a8 and undo while the dialog was open. No uncaught browser errors were observed.
- **Review follow-up** — [CS-035 through CS-040](../../CODE_SMELLS.md) cover capture order, node counts, keyboard controls, drag cleanup, announcements and opening-book position checks. Chrome checks also verified switching pieces, Escape away from the premove and choosing a bishop with Tab, ArrowRight and Confirm. Tab traverses the dialog without changing an explicit arrow-key selection. Confirm shows the chosen piece.
- **Performance** — [Measurements and limitations](../../benchmarks/chess-search.md#post-review-run) record the rejected child-board cache experiment, three retained optimizations and a separate change to tactical move ordering. Kiwipete completes depth four in the new full run. The separate 15,000-visit test still checks the node limit.

## Global constraints

- Work from the repository root. Start with `npm ci` in a fresh checkout. Run `npm test -- --run`, `npm run build` and `npm run lint`. The reviewed baseline has 385 passing tests across 71 files.
- Keep automatic draws at three occurrences and 100 reversible half-moves. Checkmate ends the game immediately. The half-move clock is independent of the search timer.
- Preserve one human premove in AI mode, including speculative pawn diagonals and recaptures of friendly-occupied squares. Revalidate it after the AI move. Preserve promotion choice for humans and automatic queen promotion for premoves.
- Preserve the worker and the no-Worker fallback, live progress, White-relative centipawns, SAN history, keyboard, mouse, touch, theme retention, orientation and preview behavior.
- Keep the configured coverage minima of **95% statements, functions and lines, 90% branches**. The older 80/70 guidance is below current enforcement.
- Keep correctness fixes, strength changes and speed experiments in separate commits. Record new regression IDs in [the smell register](../../CODE_SMELLS.md) as their fixes land, retaining previous entries and linking the relevant tests.

## Review focus

1. **Late replies** after a mode switch, retry, reset or Strict Mode remount must never commit to a new turn, even on an identical board. Tasks 2–4.
2. **Partial selections** must survive unrelated progress events without hijacking AI moves. A queued recapture must still work. Tasks 4–5.
3. **Undo during promotion** and **redo during a premove** must restore only recorded positions. Tasks 6–7.
4. **Identical boards with different histories** must receive the correct result with either a cold or warm cache. Tasks 9–11.
5. **Timeout before depth one** and **timeout during a retry** must still leave a legal move, a clean search path and usable caches. Tasks 12–13.

---

## Delivery map

| Change set | Tasks | Ready to merge when |
| --- | --- | --- |
| [A. Reliable AI turns](#a-reliable-ai-turns) | 1–3 | The five-piece crash is fixed. Errors stop once, cancellation releases the worker and an explicit retry succeeds. |
| [B. Legal moves and replay](#b-legal-moves-and-replay) | 4–8 | Every committed move is legal for its actor. Promotion and replay cannot consume stale input. |
| [C. Game and search results](#c-game-and-search-results) | 9–11 | Clocks, repetition and table reuse agree with a fresh search on the regression positions. |
| [D. Time and search quality](#d-time-and-search-quality) | 12–15 | The deadline holds inside recursion and book lookup. Checked leaves and selective search have reference tests. |
| [E. Measured speed improvements](#e-measured-speed-improvements) | 16–19 | Fixed-depth results match, and retained optimizations improve repeated measurements. |
| [F. Test and UI maintenance](#f-test-and-ui-maintenance) | 20–22 | Test sources type-check, CI enforces coverage, accessible names are correct and replay is deterministic. |

A → B → C → D → E is the recommended sequence. Start F's fixture cleanup alongside A if useful. Finish it against the final interfaces. Each change set can ship on its own once its prerequisites have landed. The [conditional work](#conditional-work) has separate decision points.

### File ownership

| Area | Existing files under `src/` | Responsibility |
| --- | --- | --- |
| Contracts | `types/chess.ts`, `engine/aiProtocol.ts` | Typed move, action, state and worker messages |
| AI lifecycle | `hooks/useAIManager.ts`, `hooks/useChessGame.ts`, `engine/aiClient.ts`, `engine/aiWorker.ts` | Request identity, abort, error, retry and worker lifetime |
| Game transitions | `hooks/gameReducer.ts`, `hooks/moveStateHelpers.ts`, `hooks/useUndoRedo.ts`, `hooks/usePieceHandlers.ts` | Actor validation, history and transient state |
| Rules | `utils/chessUtils.ts`, `utils/moveValidation.ts`, `utils/notation.ts` | Move application, legality, repetition and SAN |
| Engine | `engine/ai.ts`, `engine/search.ts`, `engine/zobrist.ts`, `engine/evaluation.ts`, `engine/openingBook.ts` | Iterations, scoring, table entries, book and timing |
| UI | `components/ChessGame.tsx`, `ChessBoard.tsx`, `ChessSquare.tsx`, `GameControls.tsx`, `PromotionDialog.tsx`, `CapturedPieces.tsx` | Event routing, choices, announcements and focus |

Within tasks, paths beginning with `hooks/`, `components/`, `utils/`, `engine/`, `types/` or `test/` are relative to `src/`. Test filters below match filename fragments under that module's `__tests__/` directory. Labels marked **new** identify proposed files.

### How to execute a task

For a behavior change, write the regression first and run the stated test filter before and after the edit. For a speed-only change, use the measured excess work as the initial failure and keep the chess assertions green. Check the first failure against the stated symptom. If an earlier change already fixed it, demonstrate the regression against the reviewed behavior and keep the assertion. Do not count import failures, missing mocks or asynchronous timing races as evidence.

For each implementation commit, run `npm run lint && npm run test:quick`, review `git diff --check`, stage only the task files and commit with the suggested subject. At each change-set boundary run the applicable [release checks](#release-checks). Use controlled workers and fake clocks instead of arbitrary sleeps. Test code below gives assertions for the named fixtures, with setup described in each step.

## A. Reliable AI turns

### Task 1 — Bound the endgame scan

**Files** — `engine/evaluation.ts`, `engine/__tests__/evaluation.endgame.test.ts`, `engine/__tests__/aiProtocol.integration.test.ts` **new** and `test/chessTestUtils.ts`.

**Interface** — Keep `evaluate(board: Board, turn: PieceColor, halfMoveClock?: number): number`. Add a test-only `position(pieces: Partial<Record<Square, ChessPiece>>, turn: PieceColor, clock = 0): GameState`. Build from `initialGameState` and `createEmptyBoard`, with no castling rights, no en passant, fresh histories and a single seeded root. Use `setPiece` and `seedPositionCounts` with `positionCounts: {}`. Derive check and terminal flags from the fixture board. Reset search globals between cases.

- [ ] Write `king can examine the queen square`. White Kg5 Qd5, Black Kd4 to move. Assert `expect(Number.isFinite(evaluate(board, 'black'))).toBe(true)`. Mirror ranks and swap colors. Include a protected queen and an undefended queen.
- [ ] Reproduce the full crash through the unmocked `runAiRequest` with White Kg5 Qb5 Pd5, Black Kd4 Qd6, White AI, balanced, depth 1, 1,200 ms and a book miss. Assert `expect(messages.map(m => m.type)).toEqual(['progress', 'done'])` and verify the move with `getValidMoves`.
- [ ] Run `npm test -- --run evaluation.endgame.test.ts aiProtocol.integration.test.ts`. Expect an out-of-board read or an error response.
- [ ] In `forcedMateEndgameHeuristic` handle the candidate occupied by the major piece before scanning rays. Model its capture and the defending king’s reach. Bound every ray at the board edge and reject zero-length rays. Keep weights unchanged.
- [ ] Rerun both files plus `mate.endgame.test.ts`. Require a finite score, a legal move and no exception. Commit `fix(engine): bound king escape evaluation near a queen`.

### Task 2 — Stop retries after a failed turn

**Files** — `types/chess.ts`, `hooks/gameReducer.ts`, `hooks/useAIManager.ts`, `hooks/useChessGame.ts`, `components/ChessGame.tsx`, `components/GameControls.tsx`, `test/chessTestUtils.ts`. Tests in `hooks/__tests__/useAIManager.failure.test.ts` **new**, `hooks/__tests__/useAIManager.progress.test.ts`, `hooks/__tests__/gameReducer.aiProgress.test.ts` and `components/__tests__/GameControls.aiProgress.test.tsx`.

**Interface** — Add `GameState.aiRevision: number` (initial 0), `aiError: string | null` (initial null), `AI_FAILED { revision: number, message: string }`, `RETRY_AI` and `GameControlsProps.onRetryAI: () => void`. Tag thinking and progress actions with the captured revision. Supply `onRetryAI` wherever controls are mounted. Update the typed initializers, dispatch sites and test props in this commit.

- [ ] Write `failed turn waits for retry` with the real reducer. Exercise a rejected iterator, worker construction failure and empty completion. Drain pending timers twice. Assert `expect(start).toHaveBeenCalledTimes(1)`, `expect(state.aiThinking).toBe(false)`, `expect(state.aiProgress).toBeNull()` and unchanged history.
- [ ] Test `Retry AI move` by accessible name. A click starts exactly one new request. An old failure cannot hide its progress. A retry in human mode or after game end does nothing.
- [ ] Run `npm test -- --run useAIManager.failure useAIManager.progress GameControls.aiProgress`. Expect repeated requests, an uncaught rejection or missing recovery UI.
- [ ] Increment the revision on a committed position change, successful history navigation, reset, mode/settings change or explicit retry. Reset must advance from the prior value. Clear transient AI state on invalidation. Selection, queue edits, progress, orientation and theme leave the revision unchanged.
- [ ] Catch and classify errors and empty completions. Settle the live revision once with the message “AI could not finish this turn.” and a retry button. Suppress stale actions and block automatic starts while an error or promotion is pending. Allow new revisions to start even when the side to move stays the same.
- [ ] Rerun the filter and `gameReducer.aiProgress.test.ts`. Assert one error announcement, no unhandled rejection and one successful move after retry. Commit `fix(ai): settle failed turns and expose explicit retry`.

### Task 3 — Cancel silent workers and clear the correct cache

**Files** — `engine/aiClient.ts`, `hooks/useAIManager.ts`, `hooks/useChessGame.ts`, `hooks/useUndoRedo.ts`, `engine/__tests__/aiClient.test.ts`, `hooks/__tests__/useAIManager.failure.test.ts` and `hooks/__tests__/useAIManager.progress.test.ts`.

**Interface** — Extend `computeBestMoveProgressAsync(state: GameState, depth: number, moveTimeMs: number, signal?: AbortSignal): AsyncGenerator<AiProgress>`. Export `resetAIClient(): void`. Keep worker request IDs distinct from reducer revisions.

- [ ] Write `abort wakes a silent request` with the existing fake worker. Abort before the first response and between depths. Assert `expect(worker.terminated).toBe(true)`, that the outstanding iterator settles, and that a replacement receives only its own messages.
- [ ] Test settings changes, undo, reset, mode toggle and unmount during a request. Also reset an idle worker after completion. Strict Mode setup/cleanup/setup must leave one live request. A successful AI move followed by a legal premove starts one fresh search on the new board.
- [ ] Run `npm test -- --run aiClient.test.ts useAIManager.failure useAIManager.progress useUndoRedo`. Expect a pending iterator, a reused stale worker or a missed restart.
- [ ] Give each run an AbortController. On abort, detach listeners, wake the pending iterator, drop queued messages and terminate only its worker. Make cleanup idempotent and guard old `finally` blocks by owner ID. Wrap `postMessage` in cleanup coverage. Keep the successful worker warm.
- [ ] Start work from revision changes with a stable snapshot of engine inputs. Cancel in effect cleanup. Treat cancellation as silent. Replace the main-thread-only reset calls with `resetAIClient`, disposing the worker and clearing the fallback table. Do not cancel a live turn for a disabled history shortcut.
- [ ] Rerun the filter with worker and no-Worker cases. Require prompt replacement without waiting for a progress event, no stale dispatch and no automatic restart on a cosmetic update. Commit `fix(ai): cancel obsolete requests and reset worker caches`.

## B. Legal moves and replay

### Task 4 — Commit AI moves independently of UI selection

**Files** — `types/chess.ts`, `hooks/useAIManager.ts`, `hooks/gameReducer.ts`, `hooks/moveStateHelpers.ts`. Update `hooks/__tests__/useAIManager.progress.test.ts`, `gameReducer.premove.test.ts` and `useUndoRedo.test.ts` in that directory.

**Interface** — Define `PromotionPiece = Exclude<PieceType, 'king' | 'pawn'>` and `EngineMove = { from: Square, to: Square, promotion?: PromotionPiece }`. Add `{ type: 'AI_MOVE', revision: number, move: EngineMove }`. Use `EngineMove` for `AiProgress.bestMove` (nullable) and `pv` elements. Add `isLegalMoveForTurn(state: GameState, move: EngineMove): boolean` in the move helpers.

- [ ] Write `partial selection cannot capture the AI dispatch`. Play e4 d5 Nf3, select e4 and deliver d5–d4. Assert `expect(next.moveHistory[next.moveHistory.length - 1].notation).toBe('d4')`, `expect(next.premove).toBeNull()` and White to move. Reset, re-enter AI mode and deliver the old revision again. Assert that even an otherwise legal reply for the new board is ignored.
- [ ] For Black Ka8 Ph2 against White Kc6 Qb6, dispatch h2–h1. Assert `expect(getPiece(next.board, 'h1')?.type).toBe('queen')`, no dialog and exactly one new move. Reject an illegal current response with Task 2's error state. Ignore a stale response without disturbing the live turn.
- [ ] Run `npm test -- --run gameReducer.premove useAIManager.progress useUndoRedo`. Expect the AI dispatch to disappear into selection or the promotion to stall.
- [ ] Dispatch one `AI_MOVE` after the existing final event-loop yield. Validate revision, mode, AI side, playable status, source ownership, legal targets and promotion rank. Compute legality from the live board with rights and en passant. Use `createMoveFromState` and `applyMoveToState` directly. Default an AI promotion to queen until Task 8 supplies the move choice.
- [ ] Update simulated AI moves in these tests to use the new action. Confirm a queued legal premove runs once, an invalid one is discarded and no AI move needs `SELECT_SQUARE`. Rerun the filter. Commit `fix(game): validate and commit AI moves atomically`.

### Task 5 — Validate human input and unify premove cancellation

**Files** — `hooks/gameReducer.ts`, `components/ChessBoard.tsx`, `components/ChessSquare.tsx`, `hooks/__tests__/gameReducer.premove.test.ts`, `components/__tests__/ChessBoard.premove.test.tsx`, `components/__tests__/DragAndDrop.test.tsx`.

**Interface** — Retain `handlePieceDrop(from: Square, to: Square): void`. Add `clearSelection(state: GameState): GameState` and use `CLEAR_PREMOVE` for explicit cancellation. Use Task 4's legality predicate for ordinary moves.

- [ ] Test `rejects stale targets`. In AI mode play e4, select d2, toggle to PvP and click e3. Assert `expect(next.moveHistory.map(m => m.notation)).toEqual(['e4'])` and the pawn remains on d2. Repeat after changing AI side. Select e2 then supply a1→e4 as drop data. Assert `expect(next).toBe(selected)` at reducer level.
- [ ] Test `human cannot move Black AI` after e4. Verify mouse, keyboard and touch cannot play e7–e5. A selected human piece can still target an AI-occupied square. Retain the friendly-square recapture test with both capture and non-capture replies.
- [ ] Test source click, Escape from the focused destination and the cancel button. Assert `expect(next.premoveNotice).toBe('cancelled')` and no ghost. Run `npm test -- --run gameReducer.premove ChessBoard.premove DragAndDrop GameControls.premove` and confirm the illegal move or stale notice.
- [ ] Resolve a selected destination before deciding whether a new source is selectable. Require `from === selectedSquare` for human drops. On an AI turn accept only a human premove from `getPremoveMoves`. On a human turn require fresh legal targets. Clear targets, queue and pending choice on ownership changes. Keep reducer validation authoritative for every input device.
- [ ] Route board Escape and source cancellation through the same transition. Rerun the filter plus `PointerSelection TouchDnD KeyboardMoves`. Commit `fix(board): guard move sources and unify premove cancellation`.

### Task 6 — Replay only recorded moves

**Files** — `types/chess.ts`, `hooks/gameReducer.ts`, `hooks/moveStateHelpers.ts`, `hooks/useUndoRedo.ts`, `test/chessTestUtils.ts`. Tests in `hooks/__tests__/gameReducer.invariants.test.ts` **new**, `hooks/__tests__/useUndoRedo.test.ts`, `gameReducer.premove.test.ts`, `useChessGame.shortcuts.test.ts` and `useChessGame.promotion.test.ts`.

**Interface** — Add `GameState.redoGroups: Array<1 | 2>` initialized to `[]`. One user undo records the number of plies removed. Implement `undoTurn(state: GameState): GameState` and `redoTurn(state: GameState): GameState` as reducer-level transactions. Keep the existing single-move helpers internal to those transactions.

- [ ] Test `redo ignores queued input`. In PvP play e4 e5 Nf3 Nc6, undo three times, switch to Black AI, queue d4, redo twice before a reply. Assert `expect(history.map(m => m.notation)).toEqual(['e4', 'e5', 'Nf3'])` and Nc6 is the only remaining redo.
- [ ] Test `redo restores the original AI reply`. From e4 e5 in PvAI, undo then redo once. Assert `expect(after.moveHistory).toEqual(before.moveHistory)` and that a worker stub offering c5 was never called. Also test a single human ply undone before the AI replied, multiple undo groups, AI as White and a new branch.
- [ ] Test `undo closes a stale promotion`. White Kh1 Pa7, Black Kh8 Ra8. Black plays Rb8, White requests a8, then Ctrl/Cmd+Z and a late confirmation. Assert `expect(state.pendingPromotion).toBeNull()`, Black to move and the rook back on a8.
- [ ] Run `npm test -- --run useUndoRedo gameReducer.premove useChessGame.shortcuts useChessGame.promotion`. Expect a wrong mover, a replacement search or an obsolete promotion.
- [ ] Add the seeded history test from [release checks](#release-checks). Replace the hook's double dispatch with one undo action. Remove two plies only when the last AI reply has a preceding human move in PvAI. Otherwise remove one available ply. Pop the recorded count on redo even if mode changed. Clear selection, queue, notices and promotion **before** replay. Preserve unconsumed groups and original timestamps. Clear both stacks on a new branch or reset.
- [ ] Revalidate the pending pawn, player, destination and promotion rank on confirmation. Keep history and AI revision unchanged on a no-op. Compare the restored board, turn, SAN, counts, clock, status, rights and en passant after each round trip. Rerun the filter plus `moveStateHelpers useChessGame.castling gameReducer.invariants`. Commit `fix(history): replay recorded turns without consuming live input`.

### Task 7 — Respect the focused promotion control

**Files** — `components/PromotionDialog.tsx` and `components/__tests__/PromotionDialog.ui.test.tsx`.

**Interface** — Keep `onSelect(piece: PromotionPiece): void` and `onCancel(): void`. Preserve the current focus trap and accessible button names.

- [ ] Extend `setupGameWithPromotionPending` cases. Focus Cancel via Tab and press Enter or Space. Assert `expect(screen.getByLabelText('e7 white pawn')).toBeInTheDocument()` and `expect(trigger).toHaveFocus()`. Repeat with Rook, Confirm, Escape and arrow navigation to Bishop.
- [ ] Run `npm test -- --run PromotionDialog.ui`. Expect an unwanted queen or lost focus.
- [ ] Leave Enter and Space to native buttons. On arrow changes move actual focus to the selected option. Store the opener only on open and restore it from that effect's cleanup when still connected.
- [ ] Rerun the filter plus `App.a11y KeyboardMoves`. Require one action per key and a restored board focus. Commit `fix(a11y): activate the focused promotion control`.

### Task 8 — Simulate the same promotion that reaches the board

**Files** — `utils/chessUtils.ts`, `utils/notation.ts`, `hooks/moveStateHelpers.ts`, `engine/search.ts`, `engine/ai.ts`, `engine/zobrist.ts`, `engine/openingBook.ts`. Tests in `utils/__tests__/chessUtils.test.ts`, `utils/__tests__/notation.test.ts`, `engine/__tests__/promotion.test.ts` **new**, `hooks/__tests__/moveStateHelpers.test.ts`.

**Interface** — Use `EngineMove` in search results, cache moves, PV extraction, book candidates and `computeBestMove`. Keep `applyEngineMove` as the shared board transition. Pass `{ applyPromotion: true, promotionPiece: move.promotion ?? 'queen' }` on every live simulation. Preserve the explicit opt-out for existing utility callers.

- [ ] Test `promotion changes attacks` with White Kb6 Pa7 against Black Kh8. After a8=Q assert `expect(isKingInCheck(child.board, 'black')).toBe(true)`. Test capture promotion, both colors, SAN, PV and the forced h2–h1 case from Task 4 through the real search.
- [ ] Run `npm test -- --run promotion chessUtils notation moveStateHelpers`. Confirm a pawn survives on the search board or the principal variation disagrees with play.
- [ ] Use the shared transition for board placement, captures, rook moves and next rights in `applyMoveCore`. Keep recording, clocks, history, undo data and premove decisions there. Ensure the UI path never commits a pending human choice early.
- [ ] Carry explicit queen promotion through normal and capture search, ordering, book, cache, PV and AI delivery. Verify board parity for normal moves, both castles, en passant and all human promotion choices. Rerun the filter plus `openingBook ai.progress useChessGame.castling`. Commit `fix(engine): apply promotions throughout search and replay`.

## C. Game and search results

### Task 9 — Resolve mate before draws and count repeatable positions

**Files** — `utils/chessUtils.ts`, `utils/moveValidation.ts`, `hooks/moveStateHelpers.ts`, `engine/ai.ts`, `engine/search.ts`. Tests in `hooks/__tests__/useChessGame.draw.test.ts`, `engine/__tests__/search.draw.test.ts` and `utils/__tests__/chessUtils.test.ts`.

**Interface** — Add `effectiveEnPassant(board: Board, turn: PieceColor, target: Square | null): Square | null` to move validation. Keep `generatePositionKey`'s signature. `RepetitionContext.history` includes the root exactly once per real occurrence. Its `path` contains only simulated descendants.

- [ ] Write `mate wins at half-move 100` using White Kf6 Qg6, Black Kh8, White to move at clock 99. Play Qg7. Assert `expect(next.gameStatus).toBe('checkmate')` and `expect(next.moveHistory[0].notation).toBe('Qg7#')`. A non-mating reversible move at 99 still draws.
- [ ] Test e4 then two cycles of ...Nf6 Nf3 ...Ng8 Ng1. Expect draw on the last Ng1, active after Undo and draw after Redo. For a pinned case use White Ke1 Pe5, Black Ka8 Re8 Pd5, target d6. Assert the key equals the no-target key. Remove Re8 and assert inequality.
- [ ] Trace White Kg1 Ph2 against Black Kh8 Ph3 through Kf2 Kg8 Kg1 Kh8. With one recorded root the first return is playable. With two recorded roots the return draws. Assert `expect(ctx.path.size).toBe(0)` after each search. Run `npm test -- --run useChessGame.draw search.draw chessUtils.test.ts` and confirm the current miscounts.
- [ ] At a clock or repetition boundary, preserve mate before deciding a draw, including in search. Base SAN check suffixes on the actual resulting position. Use `effectiveEnPassant` only for position identity. Check the captured pawn and at most two adjacent pawns for legal captures, including king exposure. Preserve the raw target for play and undo.
- [ ] Skip root insertion into `path` and balance every descendant increment in `finally`. Test second and third occurrences via a factored `isRepetitionDraw(key: string, context: RepetitionContext): boolean` and a real search. Rerun the filter plus `ai.draw.integration notation`. Commit `fix(rules): prioritize mate and normalize repetition counts`.

### Task 10 — Make table scores safe to reuse

**Files** — `engine/zobrist.ts`, `engine/search.ts`, `engine/ai.ts`, `engine/__tests__/transposition.iterative.test.ts`, `engine/__tests__/search.draw.test.ts`, `engine/__tests__/tt.reset.test.ts`.

**Interface** — Keep the board hash for move ordering. Give nonterminal `TTEntry` values `bound: 'exact' | 'lower' | 'upper'`, `halfMoveClock: number` and a draw-context guard. Retain the terminal discriminant. Add `scoreToTable(score: number, ply: number): number` and `scoreFromTable(score: number, ply: number): number` as inverse operations.

- [ ] Test `full retry finds mate`. At depth 1 on Task 9's mate board with clock 0, search [−100, 100], then [−∞, +∞] using one table. Assert `expect(warm).toEqual(cold)`, `expect(warm.move).toMatchObject({from: 'g6', to: 'g7'})` and `expect(warm.score).toBe(99999)`. Test fail-low using a window above the true score, plus a mate stored and read at different plies.
- [ ] On White Ke1 Qd1 against Ke5, warm a depth-one table at clock 0 and query at 99. Assert `expect(warm99.score).toBe(0)`. Repeat with two prior occurrences of a candidate child compared with a fresh search on the same history.
- [ ] Run `npm test -- --run transposition.iterative search.draw tt.reset`. Expect Qh6 at 100 or the reused winning clock-0 score.
- [ ] Probe after terminal/draw checks and before null pruning. Return a deep enough compatible exact value, lower bound ≥ beta or upper bound ≤ alpha. Otherwise keep its legal move for ordering. Store upper when score ≤ original alpha, lower when ≥ original beta, exact otherwise. Convert mate scores to node-relative distance on store and back on read. Terminal entries recompute distance at the current ply.
- [ ] Initially restrict history-sensitive score hits to the same search root and equivalent ancestor counts. A conservative implementation uses a fresh root token for each iterative search, shared across depths and retries, plus a reversible path identifier. When equivalence is uncertain use only the move. Keep simple no-history callers compatible. Never use a position-only score from a different clock.
- [ ] Rerun the filter plus `ai.progress mate.endgame search.performance`. Verify both direct and iterative search and a worker reset between games. Commit `fix(search): honor table bounds and draw context`.

### Task 11 — Handle terminal positions and forced replies at the horizon

**Files** — `engine/search.ts`, `engine/__tests__/quiescence.test.ts`, `engine/__tests__/search.performance.test.ts`.

**Interface** — Thread `ply: number` and `repCtx?: RepetitionContext` as trailing arguments through quiescence. One node owns each path update. Reuse `hasAnyLegalMoves`, `isKingInCheck` and `isInsufficientMaterial`.

- [ ] Test `stalemate at depth zero`. Black Kh8 against White Kf7 Qg6 must return `expect(result.score).toBe(0)` at depths 0 and 1. Test the mated position from Task 9, a checking capture with a quiet king escape and a capture leaving only kings. Use complete legal boards for old tests with missing kings.
- [ ] Run `npm test -- --run quiescence search.performance`. Expect the reviewed stalemate to score −14,673 or another nonzero value.
- [ ] Evaluate terminal/draw cases before stand-pat cutoffs. When checked, search every legal evasion, including quiet blocks. Otherwise consider captures, en passant and promotions. Protect checking cycles with Task 9's path accounting. Never infer stalemate from an empty capture list alone.
- [ ] Rerun the filter plus `search.draw mate.endgame`. Confirm a quiet playable leaf retains its static option. Commit `fix(search): score terminal leaves and forced evasions`.

## D. Time and search quality

### Task 12 — Interrupt recursive search safely

**Files** — `engine/searchLimits.ts` **new**, `engine/search.ts`, `engine/ai.ts`, `engine/__tests__/ai.timeout.test.ts` and `engine/__tests__/ai.progress.test.ts`.

**Interface** — Add `SearchLimits = { deadline: number, now: () => number, signal?: AbortSignal }` and `checkLimits(limits?: SearchLimits): void`. Append optional limits to search and quiescence. Create the absolute deadline once in `computeBestMoveProgress` using a monotonic clock. Let tests inject `now`. Production worker messages still carry a duration.

- [ ] Replace the history-only timeout fixture with real moves e4 e5 Nf3 Nc6 Bb5. At balanced depth 6, 1,200 ms configured, assert `expect(progress[0].timeBudgetMs).toBe(840)`. Advance a fake clock inside depth two, a full-window retry and a capture chain. Assert `expect(last.bestMove).toEqual(completedDepthOne.bestMove)`, no second completed depth, no partial root score and an empty path.
- [ ] Run `npm test -- --run ai.timeout ai.progress`. Confirm the current iteration runs to completion after expiry. Use an injected clock or mocked clock reads, never a fixed machine-speed assertion.
- [ ] Check the same limits on node entry, in long move loops and before re-search. Unwind with a dedicated interruption signal, distinguish cancellation from timeout and propagate unrelated exceptions. Commit each iteration's result only after its search and retry finish. Protect path cleanup and table pruning with `finally`.
- [ ] Rerun the filter plus `search.draw transposition.iterative`. Require uninterrupted results to match the previous fixed-depth tests. Commit `fix(search): interrupt work at the move deadline`.

### Task 13 — Include opening work and ensure a legal first result

**Files** — `engine/ai.ts`, `engine/openingBook.ts`, `engine/aiClient.ts`, `types/chess.ts`, `components/GameControls.tsx`. Tests in `engine/__tests__/ai.timeout.test.ts`, `engine/__tests__/openingBook.test.ts`, `engine/__tests__/openingBook.style.test.ts` and `components/__tests__/GameControls.aiProgress.test.tsx`.

**Interface** — Extend `getBookMove(state: GameState, limits?: SearchLimits): Promise<EngineMove | null>`. Add `firstLegalMove(state: GameState): EngineMove | null` and `AiProgress.source = 'book' | 'search' | 'fallback'`. Pass the fallback signal from the client through to the local generator.

- [ ] Test a stalled fetch, a slow book miss, an illegal book candidate and expiration before depth one. Assert `expect(last.source).toBe('fallback')`, `expect(last.depth).toBe(0)` and that the move is legal. Cancellation must yield no move. A finished game must return no move. Test all 12 shipped lines from actual positions.
- [ ] Run `npm test -- --run ai.timeout openingBook GameControls.aiProgress`. Expect empty output or work beyond the deadline. Build existing style fixtures by playing e4 rather than editing only history.
- [ ] Start timing before the book lookup. Bound fetch and parsing waits, clear timers and avoid caching a cancelled load as a permanent miss. Check candidates against side and legal moves, pass limits to depth-two scoring and preserve style ordering. Prepare a legal fallback for a live position. Use it only when no iteration completed, never after explicit cancellation.
- [ ] Show “Time limit reached” for fallback with no invented evaluation or depth. Rerun the filter plus `aiClient useAIManager.failure`. Verify a later normal lookup works. Commit `fix(ai): cover book lookup and first move with the deadline`.

### Task 14 — Correct selective search

**Files** — `engine/search.ts` and `engine/__tests__/search.selectivity.test.ts` **new**.

**Interface** — Add a pure `reductionForMove(depth: number, index: number, tactical: boolean): number`. Preserve the existing threshold of depth ≥ 4, zero-based index > 6 and a two-ply reduction for eligible quiet moves.

- [ ] Write `late quiet move probes shallow first`. Assert `expect(reductionForMove(4, 7, false)).toBe(2)` and zero for early moves, promotions, checks, evasions and captures. Trace a late move that raises alpha and verify its next probe is full depth. Compare a tactical fixture against a search with reductions disabled.
- [ ] Test `synthetic passes never create a real draw` with an en passant target, a near-threshold clock and a pawn-only ending. Use a controlled search trace to check that the synthetic node sees no target. Real counts must remain unchanged, and no synthetic exact result can be reused for a legal position.
- [ ] Run `npm test -- --run search.selectivity search.draw`. Expect the full probe first or an inherited target.
- [ ] Probe reduced depth first. Verify an alpha improvement at normal depth before accepting it, then use a full window when needed. Skip null pruning in check and pawn-only endings. Isolate synthetic history and expire en passant. Keep a passing commit for each heuristic so either can be reverted independently.
- [ ] Rerun the filter plus `mate.endgame evaluation.search transposition.iterative`. Commit `fix(search): isolate null moves` and `fix(search): verify late moves at full depth`.

### Task 15 — Correct evaluation geometry and phase

**Files** — `engine/evaluation.ts`, `engine/__tests__/evaluation.advanced.test.ts` and `engine/__tests__/evaluation.endgame.test.ts`.

**Interface** — Retain `evaluate`. Extract `phaseWeights(nonPawnPhase: number): { mg: number, eg: number }` with the current cap of 16. Test pawn threat and shield calculations in isolation from piece-square bonuses.

- [ ] Test `white king safety looks toward rank two`. For Kg1 compare friendly pawns on f2/g2/h2 with an empty shield. Enemy pawns on f2 or h2 attack g1. Mirror colors and ranks. Assert `expect(phaseWeights(0)).toEqual({mg: 0, eg: 1})` and `expect(phaseWeights(24)).toEqual({mg: 1, eg: 0})`.
- [ ] Run `npm test -- --run evaluation.advanced evaluation.endgame`. Confirm reversed attack rows or phase weights. Replace old four-argument evaluator calls with `evaluate(board, turn, halfMoveClock)`.
- [ ] Calculate the attacking pawn's source by subtracting its movement direction from the king row. Look one friendly step forward for shields. Set middlegame weight to clamped phase divided by 16 and endgame weight to its complement. Land geometry and phase in separate commits.
- [ ] Rerun the filter plus `openingBook.style evaluation.search mate.endgame`. Investigate changed tactical choices before changing expectations. Commit `fix(eval): orient pawn threats and shields` and `fix(eval): weight phases by remaining material`.

## E. Measured speed improvements

### Task 16 — Establish a reproducible baseline

**Files** — `utils/__tests__/perft.test.ts` **new**, `engine/__tests__/search.benchmark.test.ts` **new**, `engine/search.ts`, `engine/searchLimits.ts`, `package.json` and `docs/benchmarks/chess-search.md` **new**.

**Interface** — Add optional per-run `SearchStats` with `nodes`, `qNodes`, `evaluations`, `orderingApplications`, `searchedApplications` and `defenderMaps` counters. Use opt-in instrumentation with zero shared mutable state. Define `bench:chess` as `vitest run --mode benchmark --environment node --minWorkers=1 --maxWorkers=1 --testTimeout=180000 search.benchmark.test.ts`. Keep the timing harness opt-in via `import.meta.env.MODE === 'benchmark'` and Vitest `--mode benchmark`.

- [ ] Implement a test-only legal leaf counter using `getValidMoves` and `applyEngineMove` with all four promotions. Assert `expect(startCounts).toEqual([20, 400, 8902, 197281])` and `expect(secondCounts).toEqual([48, 2039, 97862])` for the second position in the [review baseline](../../reviews/398315e.md#verification-baseline). Check that neither input board changes.
- [ ] Add `counts match repeated fixed-depth runs`. Assert identical move, score and node totals with reset caches, `expect(stats.nodes).toBeGreaterThan(0)` and unchanged results with counters disabled. Run `npm test -- --run perft search.performance` and the benchmark test with `--mode benchmark`. The missing counters should fail while the reviewed leaf counts already pass.
- [ ] Count once per actual operation. For each of the initial board, the Bb5 fixture in Task 12, the second perft board and a rook endgame (White Ke1 Ra1, Black Ke8), run depth 4 full-window with a fresh table and seeded history. Use five separate timed runs at difficulty 6 on the off-book fixture. Record configured/effective budgets, elapsed time and last completed depth.
- [ ] Run `npm run bench:chess`. Record revision, Node version, hardware, position, clock, move, score, node counts and median time. For comparisons discard one warm-up pair and alternate execution order across seven measured pairs. Keep raw samples in the benchmark note. Commit `test(engine): establish legal move and search benchmarks`.

### Task 17 — Remove per-file coordinate allocation

**Files** — `engine/evaluation.ts`, `engine/__tests__/evaluation.advanced.test.ts` and `docs/benchmarks/chess-search.md`.

**Interface** — Preserve `rookFileBonuses(board: Board): number` and all evaluator scores.

- [ ] Add `rook files preserve evaluation` covering open, semi-open and closed files, doubled rooks and mirrored colors. Freeze pre-change scores after Task 15. Assert `expect(scoresAfter).toEqual(scoresBefore)`. Capture the old allocation trace for `rookFileBonuses` during the Bb5 benchmark. The old implementation builds eight coordinate lists per evaluation.
- [ ] Run `npm test -- --run evaluation.advanced` and `npm run bench:chess`. The parity cases should pass before the change. Use the allocation trace as the failing performance check.
- [ ] In `rookFileBonuses` replace `Array.from` and tuple iteration with a bounded row loop using `board[row][file]`. Preserve pawn flags, bonus values and scan order. Avoid changing other evaluator logic.
- [ ] Repeat tests and benchmark, confirming identical moves, scores and node counts and absence of those allocations. The review's 772.5→631.9 ms was a single-position experiment. Record fresh results. Commit `perf(eval): remove rook file coordinate arrays` only if the repeatable benefit survives.

### Task 18 — Eliminate the unused defender map

**Files** — `engine/search.ts`, `engine/__tests__/search.performance.test.ts`, `engine/__tests__/search.benchmark.test.ts` and `docs/benchmarks/chess-search.md`.

**Interface** — Replace `seeGain` and its map helpers with `captureOrderScore(victim: ChessPiece, mover: ChessPiece): number`, preserving `1000 + pieceValues[victim.type] - pieceValues[mover.type]` for occupied capture targets.

- [ ] Test `capture ordering needs no opponent move map` with a defended queen, hanging rook and pinned defender. Assert `expect(stats.defenderMaps).toBe(0)` on the Bb5 fixture in the regular performance test and compare fixed-depth results with Task 17. Keep existing en passant ordering unchanged.
- [ ] Run `npm test -- --run search.performance`. Expect positive map construction counts. The reviewed implementation built 2,131 maps for zero useful lookups on one fixture.
- [ ] Remove `buildAttackerMap`, `attackersToSquare` and the ineffective recapture deduction. Preserve check, killer, history and opening-pattern bonuses and stable ties. Remove the obsolete counter after recording the comparison and retain score/order assertions.
- [ ] Rerun the filter and `npm run bench:chess`. Require identical moves, scores and node totals. Commit `perf(search): remove unused defender generation`.

### Task 19 — Reduce duplicate move simulation

**Files** — `engine/search.ts`, `utils/moveValidation.ts`, `engine/__tests__/quiescence.test.ts`, `engine/__tests__/search.performance.test.ts` and `docs/benchmarks/chess-search.md`.

**Interface** — Reuse `EngineMoveResult` with each ordered move inside its node. Add `getTacticalTargets(board: Board, from: Square, color: PieceColor, rights: CastlingRights, ep: Square | null): Square[]` for nodes outside check. Preserve target order.

- [ ] Test `searched child reuses the ordering simulation` with a spy on `applyEngineMove` at a single non-checking node. Assert one application per ordered move there. Test `tactical targets match filtered legal moves` over the perft fixtures, en passant, pinned captures, quiet promotions and discovered checks. Compare with `expect(actual).toEqual(reference)`. Count legality probes on quiet pieces.
- [ ] Run `npm test -- --run search.performance quiescence perft`. Expect duplicate applications and quiet-move legality checks.
- [ ] First reuse the already computed child result instead of applying the same move twice. Benchmark retained memory as well as time. If holding all children is expensive, leave the original representation and record the result.
- [ ] Separately filter pseudo-legal targets to captures, en passant and promotions before checking king safety. Preserve Task 11's independent terminal detection and full evasion path. Avoid mutating shared boards.
- [ ] Rerun the filter plus `mate.endgame` and `npm run bench:chess` after each experiment. Retain only measured wins with unchanged chess outputs. Commit independently as `perf(search): reuse simulated children` and `perf(search): filter tactical targets before legality checks`.

## F. Test and UI maintenance

### Task 20 — Make the test suite type-safe and enforce coverage in CI

**Files** — `tsconfig.tests.json` **new**, `package.json`, `package-lock.json` if test-only declarations are needed, `test/chessTestUtils.ts`, `test/setup.ts`, affected tests under `src/{components,hooks,engine,utils}/__tests__/`, `.github/workflows/ci.yml`, `README.md` and `AGENTS.md`.

**Interface** — Add `npm run typecheck:tests` as `tsc --noEmit -p tsconfig.tests.json`. Extend `tsconfig.json`, include `src/**/*.ts` and `src/**/*.tsx`, override `exclude` with `[]`, use ES2022 library declarations alongside DOM and DOM.Iterable for tests and include Vitest globals, Vite client types and jest-dom matchers. Keep the application target unchanged.

- [ ] Run the additional check from the [review](../../reviews/398315e.md#verification-baseline) first. Record the current diagnostic groups. The original ad hoc run reported 94 diagnostics in 36 files. The new library declarations and earlier tasks will change that number.
- [ ] Repair `baseGameState`, action factories and test props with complete defaults. Migrate stale evaluator calls and hook result types. Keep intentional invalid-input tests narrow and documented. Supply jest-axe declarations and Vitest matcher augmentation. Avoid broad casts, global suppressions and lower production strictness.
- [ ] Fix unwrapped focus updates and pending timers in `App.a11y.test.tsx`, `KeyboardMoves.test.tsx` and `GameControls.integration.a11y.test.tsx`. Replace the impossible d1→g8 capture in `useChessGame.draw.test.ts` with White Ke1 capturing an undefended black rook on e2 against Black Ke8. Assert `expect(next.moveHistory).toHaveLength(1)` and `expect(next.gameStatus).toBe('draw')`.
- [ ] Run `npm run typecheck:tests` and `npm test -- --run`. Require zero type diagnostics, the corrected draw assertion, no new warnings and no loss of test coverage. Commit `test: type-check chess fixtures and correct stale assertions`.
- [ ] In CI add test type-checking and replace the uninstrumented test step with `npm run test:coverage`. Preserve the existing Node matrix, lint and build. Align documented minima to `vitest.config.ts`. Run the same sequence locally, confirm the coverage summary meets every threshold and commit `ci: enforce chess test types and coverage`.

### Task 21 — Announce the correct capturer

**Files** — `components/CapturedPieces.tsx`, `components/ChessBoard.tsx` and `components/__tests__/CapturedPieces.test.tsx`.

**Interface** — Compute one summary per history reference in the board. Give each bar distinct `capturer: PieceColor` and `pieces: ChessPiece[]` inputs. Derive glyph color from each piece and the display location from orientation.

- [ ] Test `White takes a black pawn`. Assert `expect(within(screen.getByRole('list', {name: 'Pieces captured by white'})).getByLabelText('black pawn')).toBeInTheDocument()`. Repeat after flipping orientation, undoing and redoing, and for Black taking a white piece.
- [ ] Run `npm test -- --run CapturedPieces BoardOrientation`. Expect the opposite list label. Update contradictory test names and label expectations while retaining row position, sorting and advantage checks.
- [ ] Share the summary, render the capturer's name and keep the original visual orientation. Rerun the filter plus `ChessBoard.a11y`. Commit `fix(a11y): announce the side that captured each piece`.

### Task 22 — Keep move timestamps outside the reducer

**Files** — `types/chess.ts`, `hooks/usePieceHandlers.ts`, `hooks/useAIManager.ts`, `hooks/useChessGame.ts`, `hooks/gameReducer.ts`, `hooks/moveStateHelpers.ts` and `hooks/__tests__/moveStateHelpers.test.ts`. Update direct action fixtures identified by `npm run typecheck:tests`.

**Interface** — Add `timestamp: Date` to actions that can create a move, including `SELECT_SQUARE`, `MAKE_MOVE`, `AI_MOVE` and `COMPLETE_PROMOTION`. Pass it through `createMoveFromState` to `buildMoveRecord`. The automatic premove shares its triggering AI action's timestamp. Replay uses the original record.

- [ ] With fake timers reduce the same state and action twice, advancing time between calls. Assert `expect(second).toEqual(first)` and `expect(first.moveHistory[0].timestamp).toEqual(action.timestamp)`. Test click, drop, human promotion and the automatic premove. Restore real timers in teardown.
- [ ] Run `npm test -- --run moveStateHelpers usePieceHandlers gameReducer.premove`. Expect different timestamps. Capture the date once at the action boundary and forward it through nested reducer calls and the premove path. Never sample time while replaying.
- [ ] Rerun the filter plus `useUndoRedo useChessGame.promotion` and `npm run typecheck:tests`. Commit `refactor(game): make move timestamps deterministic`.

## Conditional work

Start these only when the stated evidence or product decision justifies them. Each item can be reviewed and reverted independently.

| Trigger | Implementation and acceptance check |
| --- | --- |
| Long-game transfer cost is visible in a browser profile | In `engine/aiProtocol.ts` define `SearchInput` containing board, player, rights, raw en passant, clock, current counts, status, settings, ply count and opening move pairs. Update `aiClient.ts`, `ai.ts` and `openingBook.ts` so late games cannot look like empty openings. Assert the request contains neither redo nor historical count snapshots. Replay the review's seeded 160-ply line. Compare actual postMessage latency and selected moves with the old payload. The 1.13 MB versus 17.6 KB figures describe local serialization. |
| Retained history still grows quadratically | In `types/chess.ts` and `hooks/moveStateHelpers.ts` store each move's resulting position key and prior count. On undo restore that count or delete a new key. Check counts after every undo and redo of the same line and across a threefold draw. Preserve the root. |
| Browser profiling shows visible input latency | In `GameControls.tsx` memoize a history child on history and preview callback. Narrow `useUndoRedo.ts` dependencies and isolate board props in `ChessGame.tsx`. Compare selection, progress, preview and queued ghost render counts. The observed selection rendered 64 squares. A progress tick already skipped square renders. Preserve pointer, touch, arrow-key and screen-reader behavior. |
| A tactical test requires AI underpromotion | Expand promotion candidates in `engine/search.ts`, including capture generation, and compare moves by promotion as well as coordinates in cache and ordering. Use White Kc6 Pc7 against Black Ka7. Assert queen promotion stalemates while rook promotion retains play and the engine chooses a winning continuation. Verify the worker, SAN and undo. |
| Search still misses budgets after the measured changes | Profile key generation and legality checks separately. Consider cached king coordinates or incremental hashing only with a full-recompute oracle, special-move round trips and Task 16's counts. Keep mutable search storage isolated from React state. Defer replacing the board or table without a measured need. |

## Release checks

- [ ] Run `npm run lint`, `npm run test:quick`, `npm test -- --run`, `npm run test:coverage` and `npm run build`. Once Task 20 lands also run `npm run typecheck:tests`. All commands must exit zero with the configured coverage thresholds intact.
- [ ] Exercise the built app in a browser with a real worker and again with Worker unavailable. Verify both AI sides, a fast book move, a deep off-book move, cancellation during thinking, reconfiguration, reset, undo/redo, a legal premove recapture, keyboard promotion, board flip and history preview. Check for unhandled promise rejections, stuck indicators and duplicate history entries.
- [ ] Run a seeded mixed-action regression in `hooks/__tests__/gameReducer.invariants.test.ts` from Task 6 onward. Use the review’s seed-42 generator. Interleave valid and mismatched drops, mode changes, AI completions, undo, redo and promotion. Replay each resulting history from its starting board. Assert legal alternating movers, equal final board and turn, matching counts and no pending promotion after navigation. Log the seed and action index on failure.
- [ ] For performance commits attach the before/after benchmark note. Retain the correctness fixes if a timing experiment regresses. Revert only the isolated optimization and rerun its filter plus the full checks.
- [ ] After local implementation commits, run `npm run changelog:update`. Inspect the generated change, commit only `CHANGELOG.md` and `.changelog-last-sha` for bookkeeping, then run `npm run changelog:check`, `git diff --check` and `git status --short`. Require a clean worktree before handoff.
