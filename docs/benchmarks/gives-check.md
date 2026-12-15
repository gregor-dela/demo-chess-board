# In-place check test

Ordering used to clone the board for every legal move to ask `isKingInCheck`. `moveGivesCheck` makes the same change on the live board and restores it.

Correctness: every legal move from the start position, plus discovered check, castling, en passant, and underpromotion, matches `isKingInCheck` after `applyEngineMove`. The board is unchanged afterwards.

Depth 4, one warmup and three measured runs, same machine, before and after. Moves, scores, and node counts stayed the same.

| Position | Move | Score | Nodes | qNodes | Before median (ms) | After run 1 | After run 2 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| initial | b1-c3 | 0 | 516 | 2908 | 108.79 | 99.28 | 101.52 |
| bb5 | g8-e7 | -25 | 1254 | 14258 | 514.69 | 396.47 | 412.60 |
| rook-knight-middlegame | e1-e8 | 119 | 183 | 898 | 32.05 | 27.75 | 28.54 |
| rook-endgame | a1-a3 | 10646 | 984 | 2196 | 103.10 | 93.85 | 97.51 |
| kiwipete | e2-a6 | 51 | 1403 | 41669 | 1402.47 | 1280.34 | 1326.29 |

Every position was faster on both later runs. The saved-board experiment that slowed three positions was not repeated. This change stays.
