# rubiks-cube-solver-01-run-20261206

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/dewikagura/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/dewikagura/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver for the make.fun competition
[`rubiks-cube-solver-01-run-20261206`](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).
One program, `main.ts`, solves ten scrambled 3×3×3 cubes in a single run.

## How it works

Kociemba two-phase search, written from scratch in TypeScript. Phase 1
reduces the cube to the G1 subgroup (edges oriented, corners twisted to
zero, middle slice solved) with pair pruning tables over twist, flip and
slice coordinates; phase 2 finishes with an optimal IDA\* over corner and
edge permutations. Each cube is solved from three orientations (one per
axis) and the shortest solution is kept. The search deepens from the
shortest known length downward, so every cube ends as close to optimal as
the budget allows, and every emitted solution is verified by replaying it
on the cube before it is written. The budget is counted in search nodes,
never wall-clock time, so two runs produce byte-identical output.

## Practice result

`grade-local` on the kit practice set: **697,332 / 1,000,000** — all ten
cubes solved (19, 20, 19, 20, 19, 19, 20, 18, 19, 18 moves), slowest
execution 17.0 s of the 60 s budget.
