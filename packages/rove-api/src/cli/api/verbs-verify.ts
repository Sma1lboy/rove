import { VERIFY_ENGINES } from "@sma1lboy/rove-core/verify/runner.ts"
import { F } from "./flags.ts"
import { handleOutcomes, handleVerify } from "./handlers-verify.ts"
import type { VerbSpec } from "./types.ts"

export const VERIFY_VERBS: readonly VerbSpec[] = [
  {
    name: "verify",
    group: "drive",
    summary:
      "Run an independent, cross-engine Agentic Rubric verifier on a task's worktree against its base ref before merging. Computes a deterministic risk profile (L0/L1/L2 + side-effect signals), auto-picks a heterogeneous engine different from the session's writer, explores sibling contracts and local diff invariants in read-only mode, returns a structured Evidence Packet, and records the run in ~/.rove/outcomes.jsonl.",
    flags: [
      F.taskId(),
      {
        name: "base",
        type: "string",
        placeholder: "REF",
        description: "Base commit or branch to diff against (defaults to PR base, task baseRef, or origin/main).",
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
]
