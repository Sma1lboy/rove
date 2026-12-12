# Verification, speculative integration, and experience flywheel

> Status: **Slices 1, 2, and 3 implemented (`rove api verify`, `outcomes`, `integrate`, `distill-guards`).**

## Problem

An empirical audit of 1,000 recent commits on `sma1lboy/rove` (2026-11-11 to 2026-12-07; ~60 commits/day in active windows) showed:

- `fix:` commits accounted for **39.7%** (397) vs. **29.0%** `feat:` (290).
- **73.0%** of source-touching `fix:` commits edited a file modified within the previous 24 hours.
- **80%** of active days had multiple commits touching the same source files on the same day.

A zero-leakage offline replay benchmark across 15 historical Rove PRs (12 verified causal regression PRs + 3 clean control PRs, stripped via `git archive` with `.git/` removed, evaluated by OpenAI Codex in read-only mode) compared diff-only review against repo-exploring Agentic Rubric verification:

| Metric | Diff-Only Baseline | Agentic Rubric Verifier |
|---|---|---|
| Ground-truth bug hit rate (exact + adjacent) | 1 / 12 (8.3%) | **7 / 12 (58.3%)** |
| Clean control code hallucinations | 1 / 3 | **0 / 3** |
| Prompt cache hit rate | 72.9% | **90.7%** |
| Median latency | 31.5 s | 87.7 s |

Key architectural conclusions from the benchmark:

1. **Diff-only review fails on real Rove bugs** because 11 of 12 regressions lived in cross-file contracts outside the diff (handoff flush paths, relay loaders, packaging manifests, sibling focus selectors).
2. **Dual-track rubrics are required**: combining local hunk checks with repo-wide contract exploration prevents missing local React remount bugs while catching cross-module regressions.
3. **Static verification tops out around ~55–65%**: mobile touch gestures, layout shift (CLS), acoustic ASR behavior, and OS-specific kernel behavior require Slice 2's speculative integration and runtime probes.

## Roadmap

1. **Slice 1 (shipped)**: `rove api verify` (deterministic `L0`/`L1`/`L2` risk profile, heterogeneous cross-engine Agentic Rubric runner, ranked Evidence Packet, optional `--repair` feedback loop) and `rove api outcomes` (`~/.rove/outcomes.jsonl` ledger).
2. **Slice 2 (shipped)**: `rove api integrate` — cross-branch symbol/side-effect collision graph, in-memory `git merge-tree --write-tree` pairwise and batch probing, and ephemeral speculative tree `--check` with per-branch failure isolation.
3. **Slice 3 (shipped)**: `rove api distill-guards` — clustering repeated findings from `~/.rove/outcomes.jsonl` into deterministic check candidates, path-scoped spatio-temporal rules, and writer→verifier routing calibration hints.

## Policy replay on 2026-12-12

We compared the original repository-aware prompt with the same prompt plus
the combined v2 role instructions. Each arm ran once on the same 12 historical
defect snapshots and 3 control snapshots, without Git history, using Codex
CLI and the requested model `gpt-6.2-astra`. The order alternated. One v2
timeout was retried. Median completed calls took 114.1 and 113.6 seconds.
This isolates the prompt. It does not measure the three-session panel or
the independent validation pass.

Both arms identified the pending PTY bytes, relay startup and lost dictation
delivery mechanisms (P03, P04, P11). Both found a related preload failure on
a different path (P01). We counted a hit only for the same failure mechanism
as the recorded fix. The control C02 exposed a real hover bug that had since
been fixed. The arms proposed 64 and 72 findings in total, including findings
outside the known fixes. These counts do not establish precision. There is
no measured recall gain from substituting prompt text alone in this sample.

On PR #3276 the validator rejected a pre-existing rename gap, then confirmed
a new large-diff buffer risk in the attempted fix. The author reproduced it
with a 33 MiB rename. All three reviewers passed the streaming implementation.
