import { PTY_LIST_VERB } from "../handlers/handler-helpers.ts"
import { PORTS_VERB } from "../handlers/service/handlers-ports.ts"
import { AGENT_TURNS_VERB } from "../handlers/session/handlers-agent-turns.ts"
import { VIEWERS_VERB } from "../handlers/session/handlers-panel.ts"
import { QUEUE_LIST_VERB } from "../handlers/session/handlers-queue.ts"
import { CONTEXT_VERB } from "../handlers/task/handlers-context.ts"
import { DIGEST_VERB } from "../handlers/task/handlers-digest.ts"
import { collect } from "../handlers/task/handlers-fanout.ts"
import { INSPECT_VERB } from "../handlers/task/handlers-inspect.ts"
import { SEARCH_VERB } from "../handlers/task/handlers-search.ts"
import { WATCH_VERB } from "../handlers/task/handlers-watch.ts"
import { REVIEW_COMMENTS_VERB } from "../handlers/work/handlers-review-comments.ts"
import { ACTIVITY_STATES_DOC } from "../tabs/activity-view.ts"
import { READ_OUTPUT_VERB } from "../tabs/read-output-verb.ts"
import { F } from "./flags.ts"
import type { VerbSpec } from "./types.ts"
import { GET_TASK_VERB } from "./verb-get-task.ts"
import { LIST_VERB } from "./verb-list.ts"

export const READ_VERBS: readonly VerbSpec[] = [
  LIST_VERB,
  GET_TASK_VERB,
  PTY_LIST_VERB,
  {
    name: "collect",
    brief: "Health snapshot of a parallel round or a repo: running, activity, diff, PR, report.",
    group: "read",
    summary: `Read-only health snapshot of a parallel round: identity, branch, lineage (.dispatcher, .groupId), .running (pty-host process truth, not a cached status), .activity (engine state + how long it has been in it, null when unknowable), per-tab .tabs with a dead tab's exit cause AND output tail, uncommitted .changes (non-zero = it cannot land; null = could not read git — do NOT treat as clean), and committed .base (ahead count + diffstat — ahead:0 is the \`succeeded but committed nothing\` tell). Select with --group (one fan-out round), --repo, or --task-ids. ${ACTIVITY_STATES_DOC}`,
    flags: [
      { name: "task-ids", type: "csv", placeholder: "a,b,c", description: "Comma-separated task ids." },
      {
        name: "group",
        type: "string",
        placeholder: "GROUPID",
        description: "Every task of one fan-out round (the `groupId` that `add --count` returns).",
      },
      F.repo(false),
    ],
    handler: collect,
  },
  CONTEXT_VERB,
  DIGEST_VERB,
  AGENT_TURNS_VERB,
  INSPECT_VERB,
  READ_OUTPUT_VERB,
  QUEUE_LIST_VERB,
  SEARCH_VERB,
  WATCH_VERB,
  PORTS_VERB,
  VIEWERS_VERB,
  REVIEW_COMMENTS_VERB,
]
