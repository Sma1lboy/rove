import { F } from "../../verbs/flags.ts"
import type { VerbContext, VerbSpec } from "../../verbs/types.ts"
import { requireTargetTaskId, simpleRpc } from "../handler-helpers.ts"

const VIEWER_SHAPE =
  "{ viewer, surface: tui|web|phone, taskId, tabId?, panel (has a side panel: web desktop only), panelOpen?, panelClosed? (views the person closed in this session; `panel-show` leaves them closed), narrow?, local (same machine as the daemon), nativeBrowser? (Rove Desktop native Chromium view), localProxy? (bridge proxies http://localhost ports) }"

export const VIEWERS_VERB: VerbSpec = {
  name: "viewers",
  brief: "List the UIs showing a task right now.",
  group: "read",
  summary: `Every UI attached and showing a task right now, so an agent knows what the human can see before it drives anything. Returns { viewers: [${VIEWER_SHAPE}] }. A TUI is surface tui (no panel, local). \`panel: true\` = a web page with a side panel, the only screen \`panel-show\` can open; \`nativeBrowser: true\` = Rove Desktop native Chromium (no iframe blocks, supports \`rove api web\`); \`localProxy: true\` = remote web page can load \`http://localhost\` through the bridge proxy. An empty list = nobody is looking. --task-id keeps one task's viewers.`,
  flags: [F.taskId(false)],
  handler: (ctx) => simpleRpc(ctx, "ui.viewers", { taskId: ctx.args.str("task-id") }),
}

export async function showPanel(
  ctx: VerbContext,
  target: { view?: string; url?: string; path?: string },
): Promise<Record<string, unknown>> {
  return simpleRpc(ctx, "panel.show", { taskId: await requireTargetTaskId(ctx), ...target })
}

export const PANEL_SHOW_VERB: VerbSpec = {
  name: "panel-show",
  brief: "Bring up the web side panel on a view of a task.",
  group: "drive",
  summary:
    'Bring up the web side panel on a view of a task: the Browser (--url), a file in the Files view or the Diff view (--path). A web page on that task opens it once (no focus steal, no task switch; a view the person closed stays closed). With no such page it is kept, across daemon restarts too, and opens when the person looks at the task. A TUI or phone has no panel. Task defaults to $ROVE_TASK_ID, then the active task. Returns { note (what happened, in plain words), shown (pages that open it now), remembered (web pages connected, on any task), viewers (as `viewers`, for the task, `panelOpen` as it is after this command), url? { reachable, frameable, via?, iframeBlocked?, reason? } }. `url.via: "proxy"` = remote viewer reaches localhost via the bridge proxy; `url.via: "native"` = Rove Desktop renders natively without iframe limits.',
  flags: [
    F.taskId(false),
    {
      name: "view",
      type: "enum",
      values: ["browser", "files", "diff"],
      required: true,
      description: "Which panel view to show.",
    },
    {
      name: "url",
      type: "string",
      placeholder: "URL",
      description: "Browser view: the http(s) page to load. Only localhost is framed over plain http.",
    },
    {
      name: "path",
      type: "string",
      placeholder: "FILE",
      description: "Files / Diff view: a file relative to the task's worktree (no `..`).",
    },
  ],
  handler: (ctx) =>
    showPanel(ctx, { view: ctx.args.str("view"), url: ctx.args.str("url"), path: ctx.args.str("path") }),
}
