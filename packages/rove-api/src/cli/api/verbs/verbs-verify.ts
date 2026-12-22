import { VERIFY_ENGINES } from "@sma1lboy/rove-core/verify/runner.ts"
import { handleDistillGuards, handleIntegrate } from "../handlers/task/handlers-integrate.ts"
import { handleOutcomes, handleVerify } from "../handlers/task/handlers-verify.ts"
import { F } from "./flags.ts"
import type { VerbSpec } from "./types.ts"

export const VERIFY_VERBS: readonly VerbSpec[] = [
  {
    name: "verify",
    brief: "Have a different engine review a task's worktree against its base before merging.",
    group: "drive",
    summary:
      "Run an independent, cross-engine Agentic Rubric verifier on a task's worktree against its base ref before merging. Computes a deterministic risk profile (L0/L1/L2 + side-effect signals), auto-picks a heterogeneous engine different from the session's writer, explores sibling contracts and local diff invariants in read-only mode, returns a structured Evidence Packet, and records the run in ~/.rove/outcomes.jsonl.",
    flags: [
      F.taskId(),
      {
        name: "base",
        type: "string",
        placeholder: "REF",
        description:
          "Primary repository base commit or branch to diff against (defaults to PR base, task baseRef, or origin/main).",
      },
      {
        name: "engine",
        type: "enum",
        values: VERIFY_ENGINES,
        placeholder: "E",
        description:
          "Verifier engine override (codex or claude). Omitted = auto-pick an engine different from the writer.",
      },
      {
        name: "model",
        type: "string",
        placeholder: "M",
        description: "Optional model override passed to the verifier engine.",
      },
      {
        name: "risk-only",
        type: "bool",
        description: "Return only the deterministic risk tier and side-effect signals without running an LLM verifier.",
      },
      {
        name: "if-risky",
        type: "bool",
        description: "Selective verification: skip the LLM verifier on L0 low-risk diffs and return verdict SKIPPED.",
      },
      {
        name: "repair",
        type: "bool",
        description:
          "Closed-loop self-repair: when verdict is BLOCK, send the ranked top findings back to the task via `send --expect-report`.",
      },
      {
        name: "allow-same-engine",
        type: "bool",
        description:
          "Permit running the same engine family as the session writer when no heterogeneous engine is installed.",
      },
      {
        name: "dry-run",
        type: "bool",
        description: "Resolve the verifier engine, risk profile, and prompt size without executing the verifier.",
      },
      {
        name: "timeout",
        type: "uint",
        default: "180",
        placeholder: "SEC",
        description: "Maximum seconds to wait for the verifier engine before aborting.",
      },
    ],
    handler: handleVerify,
  },
  {
    name: "outcomes",
    brief: "Summarize past `verify` verdicts and their costs.",
    group: "read",
    offline: true,
    summary:
      "Read and summarize verification outcome history from ~/.rove/outcomes.jsonl (verdict counts, risk distribution, writer->verifier pair effectiveness, hot defect files, latency, and token totals).",
    flags: [
      F.repo(false),
      F.taskId(false),
      {
        name: "verdict",
        type: "enum",
        values: ["PASS", "WARN", "BLOCK", "SKIPPED"],
        placeholder: "V",
        description: "Filter outcomes by verdict.",
      },
      {
        name: "writer",
        type: "string",
        placeholder: "VENDOR",
        description: "Filter outcomes by session writer vendor.",
      },
      {
        name: "verifier",
        type: "string",
        placeholder: "VENDOR",
        description: "Filter outcomes by verifier engine.",
      },
      {
        name: "limit",
        type: "uint",
        default: "50",
        placeholder: "N",
        description: "Maximum most-recent outcome records to return (0 = all).",
      },
    ],
    handler: handleOutcomes,
  },
  {
    name: "integrate",
    brief: "Check whether active branches merge together, without touching any worktree.",
    group: "read",
    summary:
      "Probe cross-branch integration across active sessions without touching any worktree: extracts per-branch file, exported-symbol, import, and side-effect manifests, detects file overlaps and zero-git-conflict semantic collisions, runs in-memory `git merge-tree --write-tree` pairwise and batch merge probes, and optionally executes `--check CMD` on the ephemeral combined tree with per-branch failure isolation.",
    flags: [
      F.repo(false),
      F.taskIds("Comma-separated task ids to speculatively integrate."),
      {
        name: "group",
        type: "string",
        placeholder: "GROUPID",
        description: "Speculatively integrate all sessions in one fan-out group.",
      },
      {
        name: "base",
        type: "string",
        placeholder: "REF",
        description: "Base commit or branch (defaults to origin/main, main, or HEAD).",
      },
      {
        name: "check",
        type: "string",
        placeholder: "CMD",
        description:
          "Optional shell command to run inside an ephemeral checkout of the combined speculative merge tree (auto-isolates individual branches if the batch fails).",
      },
      {
        name: "timeout",
        type: "uint",
        default: "180",
        placeholder: "SEC",
        description: "Maximum seconds for each speculative --check execution.",
      },
      {
        name: "limit",
        type: "uint",
        default: "12",
        placeholder: "N",
        description:
          "With --repo or --group: integrate at most N most recently updated unfinished sessions (one per worktree). Pairwise merge probes run only on pairs that share files.",
      },
    ],
    handler: handleIntegrate,
  },
  {
    name: "distill-guards",
    brief: "Turn recurring `verify` defects into candidate checks and rules.",
    group: "read",
    offline: true,
    summary:
      "Cluster recurring defects and risk signals from ~/.rove/outcomes.jsonl into deterministic check candidates, path-scoped spatio-temporal rules, and writer->verifier routing calibration hints.",
    flags: [
      F.repo(false),
      {
        name: "min-count",
        type: "uint",
        default: "2",
        placeholder: "N",
        description: "Minimum occurrences required before surfacing a guard or calibration candidate.",
      },
      {
        name: "limit",
        type: "uint",
        default: "200",
        placeholder: "N",
        description: "Maximum most-recent outcome records to inspect (0 = all).",
      },
    ],
    handler: handleDistillGuards,
  },
]
