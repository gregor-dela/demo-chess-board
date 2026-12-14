# Chess Search Benchmarks

Reproducible benchmark log for Tasks 16–19 on branch `t3/code-review-performance-smells`.

The [post-review run](#post-review-run) includes a complete Kiwipete search. The earlier tables describe the historical implementations at each stage.

## Environment

- **Base revision**: `99b56df` (`fix(eval): weight phases by remaining material`, Tasks 1–15 complete)
- **Node.js**: `v24.19.0`
- **CPU**: `AMD EPYC-Genoa Processor` (8 vCPUs)
- **Harness**: `npm run bench:chess` (`vitest run --mode benchmark --environment node --minWorkers=1 --maxWorkers=1 --testTimeout=180000 search.benchmark.test.ts`), executed under an external `timeout` backstop.

## Legal Move Generator Baseline (`perft`)

Verified in `src/utils/__tests__/perft.test.ts` using `getValidMoves` + `applyEngineMove` with all four promotion pieces and board immutability checks:

| Position | Depths | Counts |
| --- | --- | --- |
| Initial position | 1–4 | `20, 400, 8902, 197281` |
| Kiwipete (`r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1`) | 1–3 | `48, 2039, 97862` |

## Methodology and Limitations

- Every fixed-depth run resets `killers`, `history`, and uses a fresh transposition table with seeded repetition history.
- Every search call uses a real monotonic clock (`performance.now()`) with a 5,000 ms per-run wall-clock deadline (`PER_RUN_DEADLINE_MS`). Unbounded deadlines (`Infinity` / `now: () => 0`) are never used because Vitest cannot preempt a synchronous JS loop.
- During Tasks 16–19, quiescence searched captures in board order. The first Kiwipete root move used more than 64,000 quiescence visits in two seconds. Those runs stopped at 15,000 counted visits with a five-second backstop. The current harness includes both the capped run and a separate full search with the same backstop.
- Through `ec21b6a`, the regular and quiescence counters both included visits at the depth boundary. The original measurements below use that convention consistently. Since `609e3e5`, only the quiescence counter includes these visits. Use the same revision when comparing counts or fixed node budgets.
- To keep full depth-4 tactical coverage tractable, an additional simplified middlegame fixture (`rook-knight-middlegame`: `4r1k1/pp3ppp/2n2n2/3p4/3P4/2N2N2/PP3PPP/4R1K1 w - - 0 15`) is included alongside `initial`, `bb5`, and `rook-endgame`.
- The checked-in harness discards one warm-up per fixture and measures seven runs. The tables compare local medians from separate revisions. The raw samples do not establish interleaved pairs or a confidence interval. Variation in timing is expected.
- Fixed-depth scores are relative to the side to move. The timed progress stream reports White's perspective. The `bb5` position follows 1.e4 e5 2.Nf3 Nc6 3.Bb5. Three half-moves have elapsed since the last pawn move.

---

## Task 16 — Baseline (`99b56df` + instrumentation)

### Fixed-Depth 4 Full-Window (1 warm-up + 7 measured runs)

| Position | Clock | Status | Move | Score | Nodes | qNodes | Evals | Ord. Apps | Search Apps | Def. Maps | Median (ms) | Raw Samples (ms) |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `initial` | 0 | complete | `b1-c3` | `0` | 3,296 | 2,914 | 2,902 | 11,255 | 3,406 | 70 | **170.91** | `174.31, 231.28, 202.01, 163.83, 170.91, 154.18, 155.54` |
| `bb5` | 3 | complete | `g8-e7` | `-25` | 11,561 | 29,026 | 26,658 | 33,778 | 30,241 | 1,071 | **1607.94** | `1824.79, 2145.92, 1863.97, 1580.96, 1607.94, 1557.05, 1571.14` |
| `rook-knight-middlegame` | 0 | complete | `e1-e8` | `119` | 933 | 938 | 918 | 3,828 | 1,107 | 153 | **54.84** | `61.17, 54.43, 52.33, 54.84, 53.09, 64.21, 55.14` |
| `rook-endgame` | 0 | complete | `a1-a3` | `10646` | 3,094 | 2,110 | 2,024 | 9,149 | 3,143 | 99 | **153.60** | `189.81, 145.75, 149.64, 153.60, 164.80, 156.67, 151.01` |
| `kiwipete-censored` | 0 | **censored** (`node_limit=15000`) | `incomplete` | `n/a` | 63 | 14,937 | 12,912 | 338 | 14,943 | 9 | **1027.39** | `1000.57, 1027.39, 1061.35, 1020.98, 1032.64, 1031.33, 1008.74` |

### Timed Difficulty-6 Runs on Off-Book `bb5` (5 fresh-table runs)

| Run | Configured Budget (ms) | Effective Budget (ms) | Elapsed (ms) | Last Completed Depth | Move | Score (White cp) | Source |
| ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| 1 | 1200 | 840 | 840.61 | 3 | `g8-f6` | `6` | `search` |
| 2 | 1200 | 840 | 840.14 | 3 | `g8-f6` | `6` | `search` |
| 3 | 1200 | 840 | 840.14 | 3 | `g8-f6` | `6` | `search` |
| 4 | 1200 | 840 | 840.13 | 3 | `g8-f6` | `6` | `search` |
| 5 | 1200 | 840 | 840.16 | 3 | `g8-f6` | `6` | `search` |

---

## Task 17 — Remove Per-File Coordinate Allocation (`rookFileBonuses`)

Replaced `Array.from({ length: 8 }, (_, r) => [r, c])` with a direct bounded row loop (`board[r][c]`).
Zero `Array.from` allocations verified in `evaluation.advanced.test.ts`; every position produced identical moves, scores, and node/evaluation counts.

| Position | Baseline Median (ms) | Task 17 Median (ms) | Delta | Parity (move / score / nodes) | Raw Samples (ms) |
| --- | ---: | ---: | ---: | --- | --- |
| `initial` | 170.91 | **132.60** | **-22.4%** | identical (`b1-c3` / `0` / 3,296+2,914) | `148.77, 135.99, 130.54, 130.6, 133.34, 132.6, 130.41` |
| `bb5` | 1607.94 | **1413.10** | **-12.1%** | identical (`g8-e7` / `-25` / 11,561+29,026) | `1434.21, 1403.63, 1397.24, 1413.1, 1418.64, 1418.29, 1411.73` |
| `rook-knight-middlegame` | 54.84 | **47.56** | **-13.3%** | identical (`e1-e8` / `119` / 933+938) | `47.89, 47.94, 47.06, 47.56, 47.71, 47.04, 47.18` |
| `rook-endgame` | 153.60 | **128.93** | **-16.1%** | identical (`a1-a3` / `10646` / 3,094+2,110) | `195.17, 126.53, 131.44, 128.06, 128.93, 129.29, 128.53` |
| `kiwipete-censored` (15k) | 1027.39 | **873.14** | **-15.0%** | identical (censored / 63+14,937) | `877.68, 875.63, 873.06, 870.57, 873.14, 869.68, 873.27` |

Timed Bb5 (5 runs, 840 ms effective): `840.55, 840.26, 840.19, 840.15, 840.22 ms`, depth 3, `g8-f6`, `6 cp`.
**Decision**: Retain (`perf(eval): remove rook file coordinate arrays`).

---

## Task 18 — Eliminate Unused Defender Map (`captureOrderScore`)

Removed `buildAttackerMap`, `attackersToSquare`, and `seeGain` (which scanned opponent legal moves on the pre-capture board, where friendly pieces never appear as legal destinations, yielding 0 useful lookups). Replaced with `captureOrderScore(victim, mover)` preserving `1000 + pieceValues[victim.type] - pieceValues[mover.type]`.

`defenderMaps` dropped to `0` across every fixture (from 1,071 on `bb5` and 153 on `rook-knight-middlegame`) before removing the obsolete counter from `SearchStats`. Every position produced identical moves, scores, and node/application counts.

| Position | Task 17 Median (ms) | Task 18 Median (ms) | Delta vs T17 | Def. Maps | Parity (move / score / nodes) | Raw Samples (ms) |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| `initial` | 132.60 | **136.43** | +2.9% (noise) | 70 → 0 | identical (`b1-c3` / `0` / 3,296+2,914) | `150.73, 133.99, 130.12, 136.43, 141.07, 137.47, 136` |
| `bb5` | 1413.10 | **1355.48** | **-4.1%** | 1,071 → 0 | identical (`g8-e7` / `-25` / 11,561+29,026) | `1385.79, 1357.46, 1353.31, 1350.43, 1356.01, 1352.02, 1355.48` |
| `rook-knight-middlegame` | 47.56 | **39.02** | **-18.0%** | 153 → 0 | identical (`e1-e8` / `119` / 933+938) | `39.46, 38.07, 39.11, 39.96, 38.76, 39.02, 38.99` |
| `rook-endgame` | 128.93 | **124.49** | **-3.4%** | 99 → 0 | identical (`a1-a3` / `10646` / 3,094+2,110) | `124.49, 123.98, 126.94, 122.52, 126.78, 168.41, 123.97` |
| `kiwipete-censored` (15k) | 873.14 | **873.50** | +0.0% | 9 → 0 | identical (censored / 63+14,937) | `883.09, 874.72, 873.16, 871.25, 873.5, 871.61, 873.68` |

Timed Bb5 (5 runs, 840 ms effective): `840.48, 840.16, 840.16, 840.15, 840.21 ms`, depth 3, `g8-f6`, `6 cp`.
**Decision**: Retain (`perf(search): remove unused defender generation`).

---

## Task 19 — Reduce Duplicate Move Simulation

### Experiment 19A — Reuse Simulated Children in `searchNode` (NOT retained)

The experiment retained each simulated child board for the search loop. It preserved moves, scores and node counts. Applications during search fell from 30,241 to 18,719 on `bb5` and from 3,406 to 134 on `initial`. Three completed fixtures ran more slowly. Extra garbage collection is a possible cause that these measurements did not isolate.

| Position | Task 18 Median (ms) | Exp. 19A Median (ms) | Delta vs T18 | Raw Samples (ms) |
| --- | ---: | ---: | ---: | --- |
| `initial` | 136.43 | 136.03 | -0.3% | `156.4, 142.25, 136.03, 132.51, 132.79, 153.55, 128.87` |
| `bb5` | 1355.48 | 1497.21 | **+10.5% (regression)** | `1426.41, 1783.46, 1562.64, 1497.21, 1702.65, 1408.94, 1426.69` |
| `rook-knight-middlegame` | 39.02 | 44.60 | **+14.3% (regression)** | `46.04, 44.57, 45.2, 44.6, 44.89, 42.05, 41.53` |
| `rook-endgame` | 124.49 | 142.10 | **+14.1% (regression)** | `142.1, 141, 129.34, 124.22, 172.49, 159.93, 194.7` |
| `kiwipete-censored` (15k) | 873.50 | 889.41 | +1.8% | `910.9, 889.41, 890.6, 894.26, 884.31, 883.33, 887.98` |

**Decision**: Reverted per Task 19 acceptance criterion (holding all child boards per node is more expensive than re-applying only searched siblings).

### Experiment 19B — Filter Tactical Targets Before Legality Checks (`getTacticalTargets`) (RETAINED)

Added `getTacticalTargets` in `src/utils/moveValidation.ts` and wired `genCaptureMoves` (used only outside check in `quiescenceNode`) to filter pseudo-legal moves to captures, en passant, and promotions BEFORE running `isMoveLegal`, and to skip castling check scans for kings. Exact target-order parity verified across initial, Kiwipete, en passant (legal + pinned), pinned captures, quiet/capture promotions, and discovered checks; quiet-position quiescence legality probes dropped from 22 → 2.

| Position | Task 16 Baseline (ms) | Task 18 Median (ms) | Task 19B Median (ms) | Delta vs T18 | Cumulative vs T16 | Parity (move / score / nodes) | Raw Samples (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `initial` | 170.91 | 136.43 | **108.27** | **-20.6%** | **-36.7%** | identical (`b1-c3` / `0` / 3,296+2,914) | `124.25, 112.69, 108.54, 106.31, 108.27, 106.29, 106.49` |
| `bb5` | 1607.94 | 1355.48 | **898.96** | **-33.7%** | **-44.1%** | identical (`g8-e7` / `-25` / 11,561+29,026) | `941.16, 890.86, 896.96, 894.28, 905.49, 898.96, 900.13` |
| `rook-knight-middlegame` | 54.84 | 39.02 | **32.85** | **-15.8%** | **-40.1%** | identical (`e1-e8` / `119` / 933+938) | `33.83, 32.85, 33.04, 32.51, 32.92, 32.72, 32.72` |
| `rook-endgame` | 153.60 | 124.49 | **116.92** | **-6.1%** | **-23.9%** | identical (`a1-a3` / `10646` / 3,094+2,110) | `113.24, 117.05, 116.92, 127.09, 117.21, 114.8, 111.58` |
| `kiwipete-censored` (15k) | 1027.39 | 873.50 | **582.75** | **-33.3%** | **-43.3%** | identical (censored / 63+14,937) | `582.76, 596.97, 549.01, 583.58, 549.84, 535.37, 582.75` |

### Timed Difficulty-6 Runs on Off-Book `bb5` After Task 19B (5 fresh-table runs)

| Run | Configured Budget (ms) | Effective Budget (ms) | Elapsed (ms) | Last Completed Depth | Move | Score (White cp) | Source |
| ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| 1 | 1200 | 840 | 840.48 | **4** (was 3) | `g8-e7` | `25` | `search` |
| 2 | 1200 | 840 | 840.13 | **4** (was 3) | `g8-e7` | `25` | `search` |
| 3 | 1200 | 840 | 840.15 | **4** (was 3) | `g8-e7` | `25` | `search` |
| 4 | 1200 | 840 | 840.12 | **4** (was 3) | `g8-e7` | `25` | `search` |
| 5 | 1200 | 840 | 840.13 | **4** (was 3) | `g8-e7` | `25` | `search` |

**Decision** — Retain `perf(search): filter tactical targets before legality checks`. All five timed Bb5 runs in this sample reached depth 4.

## Independent rerun after implementation

At `ec21b6a`, the four completed fixtures matched the Task 16 moves, scores and node counts. Kiwipete again stopped at 63 regular and 14,937 quiescence nodes. The elapsed time for that row covers only the first 15,000 nodes.

| Fixture | Median (ms) | Seven measured runs (ms) |
| --- | ---: | --- |
| Initial | 107.71 | 125.28, 110.28, 107.71, 110.28, 106.68, 107.38, 105.69 |
| Bb5 | 871.22 | 890.95, 864.75, 864.47, 863.15, 903.09, 873.87, 871.22 |
| Rook and knight middlegame | 31.88 | 32.87, 32.43, 31.75, 33.05, 31.86, 31.88, 31.85 |
| Rook endgame | 106.14 | 106.14, 106.33, 106.95, 105.89, 106.36, 105.30, 105.91 |
| Kiwipete, incomplete | 553.07 | 551.71, 556.34, 553.03, 598.29, 553.04, 553.61, 553.07 |

With an effective budget of 840 ms, timed Bb5 searches took 840.54, 840.19, 840.11, 840.13 and 840.12 ms. The first finished depth 3 (`g8-f6`, +6 cp for White), and the other four finished depth 4 (`g8-e7`, +25 cp). The extra ply depends on machine load. The engine returns the last completed result when interrupted.

## Post-review run

The engine at `98cab9a` prioritizes high-value captures in quiescence, including captures that escape check. It considers promotion gains and en passant, and uses the attacker's value to break ties. Every legal evasion remains available. This change alters search order and node counts, so it is measured separately from Tasks 16–19.

The four previously completed searches returned the same moves and scores. Bb5 fell from 871.22 ms in the independent rerun to 450.90 ms. Kiwipete now completes depth four under the five-second backstop. The separate capped search stops early as intended.

| Depth-four fixture | Move | Score | Nodes | qNodes | Evals | Median (ms) | Seven measured runs (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `initial` | `b1-c3` | 0 | 516 | 2908 | 2897 | 112.63 | 124.98, 114.05, 110.82, 115.55, 111.78, 112.63, 110.82 |
| `bb5` | `g8-e7` | -25 | 1254 | 14258 | 13828 | 450.90 | 449.00, 484.25, 450.90, 444.44, 466.87, 444.15, 468.93 |
| `rook-knight-middlegame` | `e1-e8` | 119 | 183 | 898 | 884 | 32.54 | 33.27, 32.89, 32.47, 32.27, 32.54, 33.46, 32.38 |
| `rook-endgame` | `a1-a3` | 10646 | 984 | 2196 | 2024 | 110.07 | 114.65, 148.64, 110.91, 109.19, 109.52, 109.88, 110.07 |
| `kiwipete` | `e2-a6` | 51 | 1403 | 41669 | 37661 | 1420.33 | 1648.92, 1502.53, 1412.06, 1472.70, 1420.33, 1409.72, 1416.90 |
| `kiwipete-censored` | `incomplete` | — | 140 | 14860 | 13168 | 476.87 | 476.87, 478.18, 476.77, 477.39, 477.30, 473.89, 473.78 |

All five timed Bb5 runs finished depth five with `g8-e7` and +25 cp for White. Elapsed times were 840.59, 840.16, 840.13, 840.17 and 840.15 ms for an 840 ms effective budget.

To check the timeout fallback directly, load `KIWIPETE_FEN` with an empty history and White playing the balanced style. Reset the table before each call to `computeBestMoveProgress(state, 3, 1200)`. The short history gives an 840 ms budget. Three local runs finished depth three in 389, 333 and 319 ms, all reporting `search`, `e2-a6` and +51 cp. The [bounded regression](../../src/engine/__tests__/search.performance.test.ts) checks that the first full-window iteration finishes within 15,000 counted visits independently of the timed samples.

## Table reuse

A score or a bound cutoff is reused only when the repetition history, the path counts, and the half-move clock match. A null-move entry keeps the `null:` prefix, so it cannot satisfy a real node. Mate and stalemate entries stay position-wide. When the score is not reusable, a stored move can still order the node. The search token no longer partitions the table. The history is stored once as a short token; each entry keeps that token plus the path.

Counters are `ttPositionHits`, `ttScoreReuses`, `ttCutoffs`, and `ttOrderingOnly`. Useful share is `(score reuses + cutoffs) / position hits`.

Environment for this run: Node.js `v22.24.0`, 4 vCPUs, `Intel(R) Xeon(R) Processor`. `npm run bench:chess`.

### Fresh table, depth 4 (1 warm-up + 7 measured runs)

Moves, scores, and node counts match the post-review run. Most hits only order a move.

| Position | Move | Score | Nodes | Hits | Score reuses | Cutoffs | Ordering only | Useful share | Median (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `initial` | `b1-c3` | 0 | 516 | 126 | 0 | 5 | 121 | 0.040 | **93.55** |
| `bb5` | `g8-e7` | -25 | 1254 | 425 | 0 | 11 | 414 | 0.026 | **397.95** |
| `rook-knight-middlegame` | `e1-e8` | 119 | 183 | 4 | 0 | 0 | 4 | 0 | **29.36** |
| `rook-endgame` | `a1-a3` | 10646 | 984 | 483 | 0 | 50 | 433 | 0.104 | **95.86** |
| `kiwipete` | `e2-a6` | 51 | 1403 | 364 | 0 | 19 | 345 | 0.052 | **1292.05** |
| `kiwipete-censored` | incomplete | — | 140 | 9 | 0 | 0 | 9 | 0 | **433.27** |

Fresh-table samples (ms): initial `104.32, 96.06, 93.51, 92.73, 94.32, 93.55, 92.68`; bb5 `397.95, 418.12, 403.33, 396.52, 400.99, 395.42, 394.44`; rook-knight `30.44, 29.36, 31.1, 31.02, 29.24, 28.4, 28.67`; rook endgame `98.75, 95.93, 95.33, 95.32, 95.46, 95.93, 95.86`; kiwipete `1289.83, 1561.34, 1441.45, 1321.15, 1290.96, 1292.05, 1284.54`; censored `434.39, 431.72, 432.61, 433.15, 435.15, 434.61, 433.27`.

### Same position searched again (depth 4, three warm runs)

The second search returns the stored root score. Nodes fall to 1 and the useful share is 1.

| Position | Cold (ms) | Warm median (ms) | Cold nodes | Warm nodes |
| --- | ---: | ---: | ---: | ---: |
| `initial` | 106.40 | **0.01** | 516 | 1 |
| `bb5` | 417.60 | **0.01** | 1254 | 1 |
| `rook-knight-middlegame` | 28.73 | **0.01** | 183 | 1 |
| `rook-endgame` | 97.07 | **0.01** | 984 | 1 |

### Successive depths 1–4, then one move later

The depth-4 score matches a cold search. Shallower entries mostly order; a few cut off. After one move the score still matches a cold search of the new position. The previous line's move orders the new search. The rook endgame visited more nodes; the other three visited fewer.

| Position | Successive nodes | Successive hits | Score reuses | Cutoffs | Ordering only | Useful share | After-move nodes | Cold nodes after the move | After-move ordering |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `initial` | 222 | 53 | 0 | 0 | 53 | 0 | 315 | 434 | 63 |
| `bb5` | 532 | 155 | 0 | 4 | 151 | 0.026 | 460 | 1066 | 136 |
| `rook-knight-middlegame` | 148 | 63 | 0 | 26 | 33 | 0.413 | 111 | 193 | 45 |
| `rook-endgame` | 489 | 227 | 0 | 14 | 213 | 0.062 | 468 | 424 | 315 |

### Timed Bb5, depth limit 6, 840 ms budget

Five fresh-table runs stayed on the budget: `840.38, 840.12, 840.22, 840.25, 840.16` ms, move `g8-e7`, +25 cp. Four finished depth 5 and one finished depth 4.

Five runs that kept the table: `840.30` (depth 5, +25), `840.17` (depth 5, +25), `83.26` (depth 6, +55), `6.75` (depth 6, +55), `6.89` (depth 6, +55). The move stayed `g8-e7`.

**Decision** — Keep the shared score. A repeated search of the same draw state drops to the root entry, and a warm table lets the timed search finish depth 6. Scores, moves, and principal variations stay tied to the draw state that produced them.
