import { GROUP_VERBS } from "../bot-group/verbs-group.ts"
import { MEMORY_VERBS } from "../bot-group/verbs-memory.ts"
import { SMS_CODE_VERB } from "../bot-group/verbs-sms-code.ts"
import { BATCH_VERB } from "../handlers/handlers-batch.ts"
import { BOT_CHAT_VERBS } from "../handlers/service/handlers-bot-chat.ts"
import { BOT_DESCRIBE_VERBS } from "../handlers/service/handlers-bot-describe.ts"
import { BOT_VERBS } from "../handlers/service/handlers-bots.ts"
import { THEME_IMPORT_VERB } from "../handlers/service/handlers-theme.ts"
import { DELIVERIES_VERB, REPORT_VERB } from "../handlers/session/handlers-delivery.ts"
import { ENGINE_LIST_VERB } from "../handlers/session/handlers-engines.ts"
import { ATTENTION_DISMISS_VERB, SHOULD_RUN_VERB } from "../handlers/session/handlers-runnability.ts"
import { TODO_VERB } from "../handlers/task/handlers-todo.ts"
import { FORK_FROM_VERB } from "../rewind/fork-from.ts"
import { REWIND_VERBS } from "../rewind/verbs-rewind.ts"
import { SPACE_VERBS } from "../spaces/verbs-spaces.ts"
import { WORKFLOW_VERBS } from "../workflow/verbs-workflow.ts"
import { DOC_LIST_VERB } from "./docs/verbs-docs.ts"
import { formatFullSchema, formatGroupSchema, formatSchemaIndex, verbSchema } from "./schema-format.ts"
import { ApiError, VERB_ALIASES, VERB_GROUP_IDS, type VerbContext, type VerbGroup, type VerbSpec } from "./types.ts"
import { ROUTINE_VERBS } from "./verbs-automations.ts"
import { CREATE_VERBS } from "./verbs-create.ts"
import { DRIVE_VERBS } from "./verbs-drive.ts"
import { EDIT_VERBS } from "./verbs-edit.ts"
import { FEEDBACK_VERBS } from "./verbs-feedback.ts"
import { GATE_VERBS } from "./verbs-gates.ts"
import { GITHUB_VERBS } from "./verbs-github.ts"
import { ISSUE_VERBS } from "./verbs-issues.ts"
import { LIFECYCLE_VERBS } from "./verbs-lifecycle.ts"
import { MACHINE_UPDATE_VERB, SESSION_MOVE_VERB } from "./verbs-machine.ts"
import { PAGE_VERBS } from "./verbs-pages.ts"
import { PR_ATTACH_VERB } from "./verbs-pr.ts"
import { PUBLISH_VERB } from "./verbs-publish.ts"
import { READ_VERBS } from "./verbs-read.ts"
import { REPO_LIST_VERB, REPO_MATCH_VERB } from "./verbs-repo-match.ts"
import { REVIEW_VERBS } from "./verbs-review.ts"
import { VERIFY_VERBS } from "./verbs-verify.ts"
import { WORK_ITEM_VERBS } from "./verbs-work-items.ts"
import { WORKTREE_VERBS } from "./verbs-worktree.ts"

async function handleSchema(ctx: VerbContext): Promise<unknown> {
  const verbName = ctx.args.str("verb")
  if (verbName) {
    const v = findVerb(verbName)
    if (!v) throw unknownVerbError(verbName)
    return verbSchema(v)
  }
  const group = ctx.args.str("group")
  if (group) return formatGroupSchema(group, VERBS, VERB_GROUPS)
  if (ctx.args.bool("all")) return formatFullSchema(VERBS, VERB_GROUPS)
  return formatSchemaIndex(VERBS, VERB_GROUPS)
}

export { VERB_ALIASES }

const RETIRED_VERBS: Readonly<Record<string, { hint: string; nextCommandArgs: readonly string[] }>> = {
  "fan-out": {
    hint: "fan-out was folded into `add`: pass --count N (or --agents claude:2,codex:1) to spawn N parallel tasks of one prompt",
    nextCommandArgs: ["api", "add", "--help"],
  },
  spawn: {
    hint: "spawn was folded into `add`, which nests the new task under the calling session: --no-worktree shares the parent's directory, --parent ID names another parent, --no-parent opts out",
    nextCommandArgs: ["api", "add", "--help"],
  },
  "set-vendor": {
    hint: "set-vendor was replaced by `update --command`, which takes the engine's raw launch command (an engine id from `engine-list`, or a full command line)",
    nextCommandArgs: ["api", "update", "--help"],
  },
  ...Object.fromEntries(
    (
      [
        ["rename", "--title (with --tab to rename a tab)"],
        ["set-branch", "--branch"],
        ["set-command", "--command"],
        ["set-effort", "--effort (was --level)"],
        ["set-model", "--model"],
        ["set-status", "--status and --report-*"],
        ["pin", "--pinned true|false"],
      ] as const
    ).map(([verb, flag]) => [
      verb,
      {
        hint: `${verb} was folded into \`update\`: pass ${flag}; one update call can change several fields at once`,
        nextCommandArgs: ["api", "update", "--help"],
      },
    ]),
  ),
  "distill-guards": {
    hint: "distill-guards was removed: `outcomes` lists the past `verify` findings it was built from",
    nextCommandArgs: ["api", "outcomes", "--help"],
  },
  spotlight: {
    hint: "spotlight was removed: point the tool at the task's own worktree (`.task.worktreePath` in `get-task`)",
    nextCommandArgs: ["api", "get-task", "--help"],
  },
  "issue-set-status": {
    hint: "issue-set-status was folded into `issue-update`: pass --status",
    nextCommandArgs: ["api", "issue-update", "--help"],
  },
  "routine-set-enabled": {
    hint: "routine-set-enabled was folded into `routine-update`: pass --enabled true|false",
    nextCommandArgs: ["api", "routine-update", "--help"],
  },
}

const SCHEMA_STEP = {
  hint: "this rove has no such verb. If a skill or a doc named it, it was written for a newer Rove than the one on this PATH: check `rove --version` and update it. `rove api schema` lists the verbs this one has",
  nextCommandArgs: ["api", "schema"],
} as const

function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  const prev = Array.from({ length: n + 1 }, (_, j) => j)
  const curr = new Array<number>(n + 1).fill(0)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost)
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j] ?? 0
  }
  return prev[n] ?? 0
}

function suggestVerbs(verbName: string): string[] {
  const needle = verbName.toLowerCase()
  const maxDist = needle.length <= 4 ? 1 : 2
  return API_VERBS.map((name) => ({
    name,
    dist: editDistance(needle, name.toLowerCase()),
    prefix: name.toLowerCase().startsWith(needle) || needle.startsWith(name.toLowerCase()),
  }))
    .filter((entry) => entry.dist <= maxDist || (needle.length >= 3 && entry.prefix))
    .sort((a, b) => a.dist - b.dist || a.name.localeCompare(b.name))
    .slice(0, 3)
    .map((entry) => entry.name)
}

export function unknownVerbError(verbName: string): ApiError {
  const retired = RETIRED_VERBS[verbName]
  if (retired) {
    return new ApiError(`unknown verb: ${verbName} (removed)`, "UNKNOWN_VERB", {
      hint: retired.hint,
      nextCommandArgs: [...retired.nextCommandArgs],
    })
  }
  const suggestions = suggestVerbs(verbName)
  if (suggestions.length > 0) {
    return new ApiError(`unknown verb: ${verbName}`, "BAD_VERB", {
      hint: `did you mean: ${suggestions.join(", ")}? Or list every verb with \`rove api schema\``,
      suggestions,
      nextCommandArgs: ["api", "schema"],
    })
  }
  return new ApiError(`unknown verb: ${verbName}`, "BAD_VERB", SCHEMA_STEP)
}

const SCHEMA_VERB: VerbSpec = {
  name: "schema",
  brief: "This index; --verb gives one verb's full spec.",
  group: "discover",
  summary:
    "Explore the API. Default = a COMPACT index (groups + verb summaries, no flags). Drill in with --verb / --group; --all for the full spec.",
  flags: [
    { name: "verb", type: "string", placeholder: "NAME", description: "Full flag detail for ONE verb." },
    { name: "group", type: "string", placeholder: "G", description: "List the verbs in one group (compact)." },
    {
      name: "all",
      type: "bool",
      description: "The COMPLETE spec — every verb AND every flag (large; avoid by default).",
    },
  ],
  offline: true,
  handler: handleSchema,
}

export const VERBS: readonly VerbSpec[] = [
  SCHEMA_VERB,
  ENGINE_LIST_VERB,
  ...READ_VERBS,
  ...REVIEW_VERBS,
  DOC_LIST_VERB,
  REPO_MATCH_VERB,
  REPO_LIST_VERB,
  PUBLISH_VERB,
  PR_ATTACH_VERB,
  DELIVERIES_VERB,
  SHOULD_RUN_VERB,
  ...CREATE_VERBS,
  ...DRIVE_VERBS,
  ...VERIFY_VERBS,
  BATCH_VERB,
  REPORT_VERB,
  ATTENTION_DISMISS_VERB,
  ...GATE_VERBS,
  ...WORKFLOW_VERBS,
  ...PAGE_VERBS,
  ...SPACE_VERBS,
  ...FEEDBACK_VERBS,
  ...ISSUE_VERBS,
  ...ROUTINE_VERBS,
  ...WORK_ITEM_VERBS,
  ...EDIT_VERBS,
  THEME_IMPORT_VERB,
  ...BOT_VERBS,
  ...BOT_DESCRIBE_VERBS,
  ...BOT_CHAT_VERBS,
  ...GROUP_VERBS,
  ...MEMORY_VERBS,
  SMS_CODE_VERB,
  TODO_VERB,
  ...LIFECYCLE_VERBS,
  ...WORKTREE_VERBS,
  ...REWIND_VERBS,
  FORK_FROM_VERB,
  ...GITHUB_VERBS,
  MACHINE_UPDATE_VERB,
  SESSION_MOVE_VERB,
]

export const API_VERBS = VERBS.map((v) => v.name)

export const VERB_GROUPS: Readonly<Record<VerbGroup, readonly string[]>> = (() => {
  const byGroup = Object.fromEntries(VERB_GROUP_IDS.map((g) => [g, [] as string[]])) as Record<VerbGroup, string[]>
  for (const v of VERBS) byGroup[v.group].push(v.name)
  return byGroup
})()

export function findVerb(name: string): VerbSpec | undefined {
  const canonical = VERB_ALIASES[name] ?? name
  return VERBS.find((v) => v.name === canonical)
}
