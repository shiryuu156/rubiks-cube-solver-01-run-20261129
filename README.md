# Rubik's Cube solver — entry for rubiks-cube-solver-01-run-20261129

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/shiryuu156/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/shiryuu156/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)

A fresh Kociemba two-phase solver for the make.fun bounty
rubiks-cube-solver-01-run-20261129: one program answers 10 scrambled
3x3x3 cubes in a single run, inside a 60-second wall budget.

- Cubie model with move and pruning tables computed at runtime by BFS.
- IDA* phase 1 (multi-solution enumeration) + IDA* phase 2, two-pass,
  with move compression and an inverse-scramble trial (65/35 budget split).
- No clock, no randomness — node-count limits only, so two runs are
  byte-identical.

Measured on the kit practice set (10 cubes): **677.333** vs the house
two-phase 1.0.0 baseline **564.967**. All 10 cubes solved, deterministic
(grade-local reproduced byte for byte).

## Files

- `main.ts` — the solver: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt` for all 10 instances.
- `package.json` — `{"type": "module"}` so `main.ts` loads as an ES module.
