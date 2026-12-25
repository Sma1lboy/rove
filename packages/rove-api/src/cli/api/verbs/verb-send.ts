import { send } from "../handlers/task/handlers-tasks.ts"
import { F } from "./flags.ts"
import type { VerbSpec } from "./types.ts"

export const SEND_VERB: VerbSpec = {
  name: "send",
  group: "drive",
  summary:
    "Paste a follow-up prompt into a task's running engine (one full turn). Without --task-id, a task spawned from another Rove session replies to its dispatcher's tab (then that task's live canonical engine; nothing alive = DISPATCHER_UNREACHABLE, never a silent spawn); a Rove session with no dispatcher is refused (NO_REPLY_ADDRESS); outside a Rove session, the active task. Sent from inside another Rove task ($ROVE_TASK_ID), the prompt is prefixed with [ROVE PEER] provenance — who sent it, that it carries the owner's authorization, and how to reply (tab-precise) — so agent-to-agent messaging needs no coordinator. With --repo instead of --task-id the prompt starts a new session in that project's own checkout and is delivered there (`newSession: true`, `taskId` is the new session): a project has no standing conversation to send to. The prompt is pasted into the target composer and submitted; delivery is refused only when there is physically nothing to write to (no such tab, dead PTY, no engine process). Sending to an archived task is refused (TASK_ARCHIVED): nothing is delivered and no engine starts; `unarchive` it first. A `succeeded:` report sent from a managed task whose branch has 0 commits is REFUSED (EMPTY_SUCCESS_REPORT) — commit first, or pass --allow-empty when the task genuinely produced no commits. `delivered: true` means the bytes landed, nothing more: when the target session was already in `error` or `dead`, the reply carries `targetState` (+ `targetDetail`) — read it before waiting on an answer.",
  flags: [
    F.taskId(false),
    {
      ...F.repo(false),
      description:
        "Start a new session in this project's own checkout and deliver the prompt there (no worktree). Conflicts with --task-id, --tab and --replace.",
    },
    F.prompt(
      false,
      "Text pasted + submitted into the engine pane. One of --prompt / --prompt-file is required, except with --replace.",
    ),
    F.promptFile(),
    {
      name: "tab",
      type: "string",
      required: false,
      placeholder: "TAB",
      description:
        'Tab addressing: "tab-N" delivers to that exact alive tab (error when dead/absent). Omitted = the canonical engine tab. A new conversation is not a send: "new" is refused (BAD_TAB) and names the `add --no-worktree` that starts one.',
    },
    {
      name: "replace",
      type: "bool",
      required: false,
      description:
        "With --tab tab-N: put a new engine in that tab's own slot, carrying its conversation. Only for a tab whose engine is dead or exited (`get-task` .tabs[]: `alive: false`, or `engineAlive: false` = only the fallback shell is left); a running engine is refused (TAB_ALIVE). Same task, same tab id, same worktree: the tab is repointed at the --command engine with a fresh conversation (the old session is left untouched on disk), launched, and handed a brief of the old conversation followed by --prompt when given, so --prompt is optional. Refuses a tab with no conversation yet (NO_CONVERSATION) or an engine whose transcript Rove cannot name (NO_TRANSCRIPT). The reply adds `replacedTab`.",
    },
    {
      name: "reviewed-handoff",
      type: "bool",
      required: false,
      description:
        "With --replace, use the supplied nonempty prompt as the entire handoff. Do not prepend a generated brief.",
    },
    {
      ...F.command(),
      description:
        "With --replace: the engine that takes over the tab — an engine id from `engine-list` or a full command line. Another engine in a new conversation is `add --no-worktree --command`.",
    },
    {
      name: "model",
      type: "string",
      placeholder: "MODEL",
      description:
        "With --replace: the model for the tab's new conversation. Omitted = the task's own model when that engine is the task's, else that engine's default; \"\" = that engine's default.",
    },
    {
      name: "effort",
      type: "string",
      placeholder: "LEVEL",
      description:
        "With --replace: the reasoning effort for the tab's new conversation, one of the engine's levels (`engine-list`). Omitted = the task's own level, or the nearest one that engine declares; \"\" = that engine's default.",
    },
    {
      name: "respawn",
      type: "bool",
      required: false,
      description:
        "Revive a FREEZE-RESTORED --tab tab-N before delivering. After a pty-host restart (reboot, crash) a tab keeps its scrollback and launch command but nothing runs in it; without this flag such a tab is refused (TAB_RESTORED) rather than silently re-run — except a tab Rove itself put away as idle (engine.idleEvictAbove), which always revives. With it, the tab is respawned in place and resumes its pinned conversation when it has one (`get-task` shows each tab's sessionId) — a tab with none replays its recorded launch command, which for claude carries the task's original first prompt. Only valid with --tab tab-N.",
    },
    {
      name: "plain",
      type: "bool",
      required: false,
      description:
        "Deliver the prompt verbatim — skip the [ROVE PEER] provenance prefix. Without it the sending session is lost, the text claims no authorization, and the text can appear in Web chat as the owner's own message.",
    },
    {
      name: "ask",
      type: "string",
      required: false,
      placeholder: "ID",
      description:
        "Send as the owner's own words, written for this question of a bot's chat: its id, `none` when no question was open, or `any` for whichever is open now. When another question is open as the message arrives, nothing is sent and the call fails with QUESTION_CHANGED. Without the flag the message is never refused and never taken as an answer: an open question stays in the Inbox.",
    },
    {
      name: "allow-empty",
      type: "bool",
      required: false,
      description:
        "Report success from a task with zero commits (EMPTY_SUCCESS_REPORT is refused otherwise). For work that legitimately produces no commits — an investigation, a review, a question answered.",
    },
    {
      name: "expect-report",
      type: "bool",
      required: false,
      description:
        "Arm a delivery: the prompt gets a [ROVE] footer naming `report --delivery <id>`, the reply carries `deliveryId`, and a turn that ends without that report raises a `report_missing` Inbox row. Implied for a task added with --require-report. See `deliveries`.",
    },
    {
      name: "if-runnable",
      type: "bool",
      required: false,
      description:
        "Send only when `should-run` says the task can use a tick. The check, the delivery claim and the paste share one decision, so two ticks arriving together cannot both pass. When it refuses, nothing is pasted and the reply is `{skipped: {run:false, reason, detail?, until?, gateIds?}}` with exit 3 (a skip recorded as a `skipped` delivery when the send would have owed a report). A skip is dropped, never held for later. See `should-run`.",
    },
    {
      name: "queue",
      type: "bool",
      required: false,
      description:
        "Wait for a running turn instead of landing in it. A tab that is idle takes the prompt now, as without the flag; one that is working, waiting on a permission menu or rate-limited has it held by the daemon and pasted when its turn ends, one held prompt per turn, in order. The reply is then `{queued:true, queueId, position, tabId}`. Without it a prompt sent mid-turn lands in that turn: Codex drops the work in flight, Claude Code folds it in. A report (`--expect-report`) is armed when the prompt is pasted, not when it is held. See `queue-list`, `queue-edit`, `queue-cancel`; held prompts survive a daemon restart. A headless session showing the owner a question or approval card is never held: the card stays open as an Inbox decision (every unanswered question of it) and the prompt is delivered now, flag or not; a session running older code that cannot keep the card has the prompt held instead.",
    },
    {
      name: "interrupt",
      type: "bool",
      required: false,
      description:
        "Redirect a working engine: stop its running turn and send this prompt as soon as it stops. Implies --queue: the prompt is held the same way, then the engine's own interrupt key is pressed, so the reply is `{queued:true, queueId, position, tabId, interrupted:true}`. An idle tab takes the prompt now; a tab waiting on a permission menu or rate-limited is not interrupted (`interrupted:false`, `state`) and gets the prompt when that turn ends. Engines that have not declared an interrupt key are refused with UNSUPPORTED before anything is held.",
    },
  ],
  handler: send,
}
