# Repetition key cost

One depth-4 run on 14 Dec 2026, with `profilePositionKeys` enabled, from `5a86a09` plus call counters. Each position used a fresh table and the repetition history the fixed-depth bench uses. The clock samples are inside the measured time, so the shares below are an upper bound. `effectiveEnPassant` is timed inside `generatePositionKey`.

| Position | Move | Score | Elapsed (ms) | Key calls | Quiescence key calls | Key time (ms) | En passant time (ms) | Key share | En passant within key |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| initial | b1-c3 | 0 | 281.31 | 3423 | 2912 | 35.03 | 0.89 | 12.5% | 2.5% |
| bb5 | g8-e7 | -25 | 478.49 | 15511 | 14420 | 50.47 | 1.94 | 10.6% | 3.9% |
| rook-knight-middlegame | e1-e8 | 119 | 47.23 | 1080 | 927 | 3.30 | 0.16 | 7.0% | 4.7% |
| rook-endgame | a1-a3 | 10646 | 109.62 | 3179 | 2455 | 7.47 | 0.27 | 6.8% | 3.6% |
| kiwipete | e2-a6 | 51 | 1383.48 | 43071 | 42066 | 126.98 | 3.99 | 9.2% | 3.1% |

Moves, scores, and node counts match the recorded post-review run at `98cab9a`. After 1. e4, the repetition key ignores the uncapturable e3 square and the Zobrist hash does not.

The key is at most about an eighth of a profiled depth-4 search, and the legal en-passant check is a few percent of that. That is not enough to replace the string key. The string key stays. Counters are opt-in through `SearchStats`. The clock sample stays off unless `profilePositionKeys` is set, so a timing run does not pay for it.
