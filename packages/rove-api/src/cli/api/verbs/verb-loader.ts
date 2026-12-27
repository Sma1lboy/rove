import { VERB_ALIASES, type VerbSpec } from "./types.ts"

export { VERB_ALIASES }

type VerbLoader = () => Promise<VerbSpec>

function fromList(load: () => Promise<readonly VerbSpec[]>, name: string): VerbLoader {
  return async () => {
    const found = (await load()).find((v) => v.name === name)
    if (!found) throw new Error(`internal: missing verb "${name}" in loader`)
    return found
  }
}

const loadRead = () => import("./verbs-read.ts").then((m) => m.READ_VERBS)
const loadReview = () => import("./verbs-review.ts").then((m) => m.REVIEW_VERBS)
const loadCreate = () => import("./verbs-create.ts").then((m) => m.CREATE_VERBS)
const loadDrive = () => import("./verbs-drive.ts").then((m) => m.DRIVE_VERBS)
const loadVerify = () => import("./verbs-verify.ts").then((m) => m.VERIFY_VERBS)
const loadPages = () => import("./verbs-pages.ts").then((m) => m.PAGE_VERBS)
const loadGates = () => import("./verbs-gates.ts").then((m) => m.GATE_VERBS)
const loadFeedback = () => import("./verbs-feedback.ts").then((m) => m.FEEDBACK_VERBS)
const loadIssues = () => import("./verbs-issues.ts").then((m) => m.ISSUE_VERBS)
const loadRoutines = () => import("./verbs-automations.ts").then((m) => m.ROUTINE_VERBS)
const loadWorkItems = () => import("./verbs-work-items.ts").then((m) => m.WORK_ITEM_VERBS)
const loadEdit = () => import("./verbs-edit.ts").then((m) => m.EDIT_VERBS)
const loadLifecycle = () => import("./verbs-lifecycle.ts").then((m) => m.LIFECYCLE_VERBS)
const loadWorktree = () => import("./verbs-worktree.ts").then((m) => m.WORKTREE_VERBS)
const loadGithub = () => import("./verbs-github.ts").then((m) => m.GITHUB_VERBS)

function groupLoaders(load: () => Promise<readonly VerbSpec[]>, names: readonly string[]): Record<string, VerbLoader> {
  return Object.fromEntries(names.map((name) => [name, fromList(load, name)]))
}

export const VERB_LOADERS: Readonly<Record<string, VerbLoader>> = {
  schema: async () => (await import("./verbs.ts")).VERBS[0]!,
  "engine-list": () => import("../handlers/session/handlers-engines.ts").then((m) => m.ENGINE_LIST_VERB),
  list: () => import("./verb-list.ts").then((m) => m.LIST_VERB),
  "get-task": () => import("./verb-get-task.ts").then((m) => m.GET_TASK_VERB),
  "pty-list": () => import("../handlers/handler-helpers.ts").then((m) => m.PTY_LIST_VERB),
  ...groupLoaders(loadRead, ["collect"]),
  context: () => import("../handlers/task/handlers-context.ts").then((m) => m.CONTEXT_VERB),
  digest: () => import("../handlers/task/handlers-digest.ts").then((m) => m.DIGEST_VERB),
  "agent-turns": () => import("../handlers/session/handlers-agent-turns.ts").then((m) => m.AGENT_TURNS_VERB),
  inspect: () => import("../handlers/task/handlers-inspect.ts").then((m) => m.INSPECT_VERB),
  "read-output": () => import("../tabs/read-output-verb.ts").then((m) => m.READ_OUTPUT_VERB),
  "queue-list": () => import("../handlers/session/handlers-queue.ts").then((m) => m.QUEUE_LIST_VERB),
  search: () => import("../handlers/task/handlers-search.ts").then((m) => m.SEARCH_VERB),
  watch: () => import("../handlers/task/handlers-watch.ts").then((m) => m.WATCH_VERB),
  ports: () => import("../handlers/service/handlers-ports.ts").then((m) => m.PORTS_VERB),
  viewers: () => import("../handlers/session/handlers-panel.ts").then((m) => m.VIEWERS_VERB),
  "review-comments": () => import("../handlers/work/handlers-review-comments.ts").then((m) => m.REVIEW_COMMENTS_VERB),
  ...groupLoaders(loadReview, [
    "worktree-files",
    "worktree-file",
    "worktree-file-part",
    "worktree-search",
    "worktree-text",
    "worktree-write",
    "worktree-diff",
    "worktree-diff-file",
    "worktree-refs",
  ]),
  "doc-list": () => import("./docs/verbs-docs.ts").then((m) => m.DOC_LIST_VERB),
  "repo-match": () => import("./verbs-repo-match.ts").then((m) => m.REPO_MATCH_VERB),
  "repo-list": () => import("./verbs-repo-match.ts").then((m) => m.REPO_LIST_VERB),
  publish: () => import("./verbs-publish.ts").then((m) => m.PUBLISH_VERB),
  "pr-attach": () => import("./verbs-pr.ts").then((m) => m.PR_ATTACH_VERB),
  deliveries: () => import("../handlers/session/handlers-delivery.ts").then((m) => m.DELIVERIES_VERB),
  report: () => import("../handlers/session/handlers-delivery.ts").then((m) => m.REPORT_VERB),
  "should-run": () => import("../handlers/session/handlers-runnability.ts").then((m) => m.SHOULD_RUN_VERB),
  "attention-dismiss": () =>
    import("../handlers/session/handlers-runnability.ts").then((m) => m.ATTENTION_DISMISS_VERB),
  ...groupLoaders(loadCreate, ["add"]),
  send: () => import("./verb-send.ts").then((m) => m.SEND_VERB),
  ...groupLoaders(loadDrive, ["note", "note-list", "note-delete", "notify", "prompt", "engine-report", "set-active"]),
  ...groupLoaders(loadVerify, ["verify", "outcomes", "integrate"]),
  dispatch: () => import("../handlers/task/handlers-tasks.ts").then((m) => m.DISPATCH_VERB),
  interrupt: () => import("../handlers/session/handlers-interrupt.ts").then((m) => m.INTERRUPT_VERB),
  "resume-quota": () => import("../handlers/session/handlers-resume-quota.ts").then((m) => m.RESUME_QUOTA_VERB),
  "interrupted-list": () => import("../tabs/interrupted-turns.ts").then((m) => m.INTERRUPTED_LIST_VERB),
  "interrupted-resume": () => import("../tabs/interrupted-turns.ts").then((m) => m.INTERRUPTED_RESUME_VERB),
  "interrupted-dismiss": () => import("../tabs/interrupted-turns.ts").then((m) => m.INTERRUPTED_DISMISS_VERB),
  "queue-edit": () => import("../handlers/session/handlers-queue.ts").then((m) => m.QUEUE_EDIT_VERB),
  "queue-cancel": () => import("../handlers/session/handlers-queue.ts").then((m) => m.QUEUE_CANCEL_VERB),
  "queue-send": () => import("../handlers/session/handlers-queue.ts").then((m) => m.QUEUE_SEND_VERB),
  "pane-open": () => import("../handlers/session/handlers-pane.ts").then((m) => m.PANE_VERB),
  "pane-close": () => import("../handlers/session/handlers-pane.ts").then((m) => m.PANE_CLOSE_VERB),
  "pane-graphics": () => import("../handlers/session/handlers-graphics.ts").then((m) => m.PANE_GRAPHICS_VERB),
  "tab-close": () => import("../handlers/session/handlers-pane.ts").then((m) => m.TAB_CLOSE_VERB),
  "tab-new": () => import("../handlers/session/handlers-pane.ts").then((m) => m.TAB_NEW_VERB),
  "tab-split": () => import("../handlers/session/handlers-pane.ts").then((m) => m.TAB_SPLIT_VERB),
  "tab-revive": () => import("../handlers/session/handlers-tab-revive.ts").then((m) => m.TAB_REVIVE_VERB),
  "tab-engine": () => import("../handlers/session/handlers-tab-engine.ts").then((m) => m.TAB_ENGINE_VERB),
  "panel-show": () => import("../handlers/session/handlers-panel.ts").then((m) => m.PANEL_SHOW_VERB),
  web: () => import("../handlers/session/handlers-web.ts").then((m) => m.WEB_VERB),
  "row-token": () => import("../handlers/task/handlers-row-token.ts").then((m) => m.ROW_TOKEN_VERB),
  batch: () => import("../handlers/handlers-batch.ts").then((m) => m.BATCH_VERB),
  ...groupLoaders(loadGates, ["gate-raise", "gate-answer", "gate-withdraw", "gates"]),
  ...groupLoaders(
    () => import("../workflow/verbs-workflow.ts").then((m) => m.WORKFLOW_VERBS),
    ["workflow-run", "workflow-status", "workflow-stop", "workflow-resume"],
  ),
  ...groupLoaders(loadPages, ["page-publish", "page-list"]),
  ...groupLoaders(
    () => import("../spaces/verbs-spaces.ts").then((m) => m.SPACE_VERBS),
    [
      "space-create",
      "space-list",
      "space-check",
      "space-get",
      "space-set",
      "space-versions",
      "space-restore",
      "space-share",
      "space-unshare",
    ],
  ),
  ...groupLoaders(loadFeedback, ["feedback"]),
  ...groupLoaders(loadIssues, ["issue-list", "issue-create", "issue-update", "issue-delete"]),
  ...groupLoaders(loadRoutines, [
    "routine-list",
    "routine-create",
    "routine-update",
    "routine-delete",
    "routine-run-now",
    "routine-respond",
    "routine-emit",
    "routine-runs",
  ]),
  ...groupLoaders(loadWorkItems, ["workitem-list", "workitem-start"]),
  ...groupLoaders(loadEdit, ["update"]),
  ...groupLoaders(
    () => import("../handlers/service/handlers-bots.ts").then((m) => m.BOT_VERBS),
    ["bot-create", "bots", "bot-rename", "bot-look"],
  ),
  ...groupLoaders(
    () => import("../handlers/service/handlers-bot-describe.ts").then((m) => m.BOT_DESCRIBE_VERBS),
    ["bot-describe"],
  ),
  ...groupLoaders(() => import("../handlers/service/handlers-bot-chat.ts").then((m) => m.BOT_CHAT_VERBS), ["bot-chat"]),
  ...groupLoaders(
    () => import("../bot-group/verbs-group.ts").then((m) => m.GROUP_VERBS),
    [
      "group-info",
      "group-history",
      "group-search",
      "group-board",
      "group-board-add",
      "group-board-done",
      "group-call",
      "group-tasks",
    ],
  ),
  ...groupLoaders(
    () => import("../bot-group/verbs-memory.ts").then((m) => m.MEMORY_VERBS),
    ["memory", "memory-add", "memory-edit", "memory-delete", "memory-save"],
  ),
  "sms-code": () => import("../bot-group/verbs-sms-code.ts").then((m) => m.SMS_CODE_VERB),
  "theme-import": () => import("../handlers/service/handlers-theme.ts").then((m) => m.THEME_IMPORT_VERB),
  todo: () => import("../handlers/task/handlers-todo.ts").then((m) => m.TODO_VERB),
  ...groupLoaders(loadLifecycle, ["land", "sync", "delete", "archive", "unarchive"]),
  ...groupLoaders(loadWorktree, [
    "ensure-worktree",
    "remove-worktree",
    "checkpoint-list",
    "checkpoint",
    "export-branch",
    "discover-adoptable",
    "adopt",
  ]),
  ...groupLoaders(() => import("../rewind/verbs-rewind.ts").then((m) => m.REWIND_VERBS), ["rewind", "rewind-preview"]),
  "fork-from": () => import("../rewind/fork-from.ts").then((m) => m.FORK_FROM_VERB),
  "worktree-usage": () => import("../handlers/worktree/handlers-worktree-usage.ts").then((m) => m.WORKTREE_USAGE_VERB),
  "worktree-reclaim": () =>
    import("../handlers/worktree/handlers-worktree-reclaim.ts").then((m) => m.WORKTREE_RECLAIM_VERB),
  ...groupLoaders(loadGithub, ["github-status", "github-login", "github-logout", "github-sync", "github-apply"]),
  "machine-update": () => import("./verbs-machine.ts").then((m) => m.MACHINE_UPDATE_VERB),
  "session-move": () => import("./verbs-machine.ts").then((m) => m.SESSION_MOVE_VERB),
}

export async function loadVerb(name: string): Promise<VerbSpec | undefined> {
  const canonical = VERB_ALIASES[name] ?? name
  const loader = VERB_LOADERS[canonical]
  return loader ? await loader() : undefined
}
