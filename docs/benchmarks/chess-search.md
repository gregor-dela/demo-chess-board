# Chess Search Benchmarks

Reproducible benchmark log for Tasks 16–19 on branch `t3/code-review-performance-smells`.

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
- **Kiwipete censoring limitation**: In `quiescenceNode`, captures are currently searched in board order without MVV-LVA ordering. On Kiwipete, even depth 1 enters an exponential quiescence explosion (~99.6% `qNodes`, visiting >64k `qNodes` in 2 s during the first root move). Rather than letting depth 4 run unbounded or pretending it completed, Kiwipete is benchmarked at depth 4 under a deterministic fixed node budget (`maxNodes = 15000`, `deadline = 5000 ms`) and recorded explicitly as `censored (node_limit)`.
- To keep full depth-4 tactical coverage tractable, an additional simplified middlegame fixture (`rook-knight-middlegame`: `4r1k1/pp3ppp/2n2n2/3p4/3P4/2N2N2/PP3PPP/4R1K1 w - - 0 15`) is included alongside `initial`, `bb5`, and `rook-endgame`.
- For single-suite runs, 1 warm-up run is discarded and 7 measured runs are recorded. For head-to-head optimization comparisons (Tasks 17–19), 1 warm-up pair is discarded and execution order is alternated across 7 measured pairs where applicable, alongside full suite reruns.

---

## Task 16 — Baseline (`99b56df` + instrumentation)

### Fixed-Depth 4 Full-Window (1 warm-up + 7 measured runs)

| Position | Clock | Status | Move | Score | Nodes | qNodes | Evals | Ord. Apps | Search Apps | Def. Maps | Median (ms) | Raw Samples (ms) |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `initial` | 0 | complete | `b1-c3` | `0` | 3,296 | 2,914 | 2,902 | 11,255 | 3,406 | 70 | **170.91** | `174.31, 231.28, 202.01, 163.83, 170.91, 154.18, 155.54` |
| `bb5` | 1 | complete | `g8-e7` | `-25` | 11,561 | 29,026 | 26,658 | 33,778 | 30,241 | 1,071 | **1607.94** | `1824.79, 2145.92, 1863.97, 1580.96, 1607.94, 1557.05, 1571.14` |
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
