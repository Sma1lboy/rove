import { realpath } from "node:fs/promises"
import { isAbsolute, join, normalize, relative, resolve, sep } from "node:path"
import type { GroupPage } from "@sma1lboy/rove-core/bots/group.ts"
import { addGroupPage } from "@sma1lboy/rove-core/bots/group/pages.ts"
import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { realOn } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { validPath } from "@sma1lboy/rove-daemon/daemon/contracts/panel-target.ts"
import { type GroupSeat, groupSeat } from "../../bot-group/group-seat.ts"
import { F, VerbArgs } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { REVIEW_VERBS } from "../../verbs/verbs-review.ts"
import { daemonOf, requireTargetTaskId, simpleRpc } from "../handler-helpers.ts"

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

interface PanelTarget {
  readonly view?: string
  readonly url?: string
  readonly path?: string
}

export async function showPanel(ctx: VerbContext, target: PanelTarget): Promise<Record<string, unknown>> {
  const seat = await groupSeat(ctx)
  if (seat) return showInGroup(ctx, seat, target)
  return simpleRpc(ctx, "panel.show", { taskId: await requireTargetTaskId(ctx), ...target })
}

async function showInGroup(ctx: VerbContext, seat: GroupSeat, target: PanelTarget): Promise<Record<string, unknown>> {
  const taskId = seat.me.taskId
  const reply = isAbsolute(target.path ?? "")
    ? { target: { taskId, ...target }, shown: 0, phones: 0, remembered: 0, viewers: [] }
    : await simpleRpc<Record<string, unknown>>(ctx, "panel.show", { taskId, ...target })
  addGroupPage(seat.groupId, taskId, (reply.target ?? { taskId, ...target }) as GroupPage, seat.thread)
  return { ...reply, note: GROUP_NOTE }
}

const GROUP_NOTE =
  "ready, and not open yet: your next message in the group carries a button that opens it with one tap. Post that message now, without attaching the same file"

const READ_FILE = REVIEW_VERBS.find(({ name }) => name === "worktree-file") as VerbSpec

async function fromWorktree(ctx: VerbContext, taskId: string, typed: string): Promise<string> {
  const { task } = await daemonOf(ctx).request<{ task: { worktreePath?: string } }>("task.get", { taskId })
  const root = task.worktreePath
  if (!root) return typed
  const exec = execHostForWorktreePath(root)
  const [realRoot, real] = await Promise.all([root, typed].map((path) => realOn(exec, path).catch(() => null)))
  const inside = [relative(root, typed), relative(realRoot ?? root, real ?? typed)].find(
    (path) => path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path),
  )
  return inside === undefined ? typed : inside || "."
}

async function inOtherProject(ctx: VerbContext, typed: string): Promise<boolean> {
  const rows = await taskRows(daemonOf(ctx), ["worktreePath", "repo"]).catch(() => [])
  const roots = new Set(rows.flatMap(({ worktreePath, repo }) => [worktreePath, repo]))
  const real = await realpath(typed).catch(() => null)
  if (!real) return false
  for (const root of roots) {
    if (!root || !isAbsolute(root) || execHostForWorktreePath(root).isRemote) continue
    const rel = relative(await realpath(root).catch(() => root), real)
    if (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) && !rel.split(sep).includes(".git")) return true
  }
  return false
}

async function insideWorktree(ctx: VerbContext, taskId: string, typed: string, view = "files"): Promise<string> {
  const whole = isAbsolute(typed) && !typed.split(/[\\/]/).includes("..")
  const path = whole ? await fromWorktree(ctx, taskId, typed) : typed
  if (whole && view !== "diff" && isAbsolute(path) && (await inOtherProject(ctx, path))) return normalize(path)
  try {
    return validPath(path)
  } catch (err) {
    throw new ApiError((err as Error).message, "BAD_FLAG")
  }
}

async function pageAt(ctx: VerbContext, taskId: string, typed: string): Promise<string> {
  const path = await insideWorktree(ctx, taskId, typed)
  const named = /\.html?$/i.test(path)
  const page = named ? path : join(path, "index.html")
  const args = new VerbArgs(READ_FILE, new Map(Object.entries({ "task-id": taskId, path: page })), ctx.caller)
  const { outside } = await (READ_FILE.handler({ ...ctx, args }) as Promise<{ outside?: true }>).catch((err) => {
    if (named || !(err instanceof ApiError) || err.code !== "NOT_FOUND") throw err
    throw new ApiError(`${path} is not an HTML file, nor a folder with an index.html`, "NOT_FOUND")
  })
  if (outside && !(isAbsolute(page) && (await inOtherProject(ctx, page))))
    throw new ApiError(`${page} leads out of the task's worktree, or into .git`, "OUTSIDE_WORKTREE")
  return page
}

async function groupPath(typed: string, view: string): Promise<string | null> {
  const draft = await realpath(process.cwd())
  const real = await realpath(resolve(draft, typed)).catch(() => null)
  if (real === null || (real !== draft && !real.startsWith(draft + sep))) return null
  if (view !== "browser" || /\.html?$/i.test(real)) return real
  return realpath(join(real, "index.html")).catch(() => null)
}

export const PANEL_SHOW_VERB: VerbSpec = {
  name: "panel-show",
  brief: "Bring up the web side panel on a view of a task.",
  group: "drive",
  summary:
    'Bring up the web side panel on a view of a task: the Browser (--url, or --path for a plain HTML file that needs no server), a file in the Files view or the Diff view (--path). A web page on that task opens it once (no focus steal, no task switch; a view the person closed stays closed). With no such page it is kept, across daemon restarts too, and opens when the person looks at the task. A TUI has no panel. On a phone nothing opens by itself: the step in the chat becomes a button that shows the page. From a bot running in a group chat, its next message there carries that button. Task defaults to $ROVE_TASK_ID, then the active task. Returns { target (what was shown), note (what happened, in plain words), shown (pages that open it now), phones (phones with the session open, never counted in `shown`), remembered (web pages connected, on any task), viewers (as `viewers`, for the task, `panelOpen` as it is after this command), url? { reachable, frameable, via?, iframeBlocked?, reason? } }. `url.via: "proxy"` = remote viewer reaches localhost via the bridge proxy; `url.via: "native"` = Rove Desktop renders natively without iframe limits.',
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
      description:
        "A file inside the task's worktree, relative to it or absolute (no `..`). Except in the diff view, also the absolute path of a file in another session's worktree or project: no copy is needed. Browser view: an HTML file, or a folder with an index.html; it runs sandboxed, with the CSS, scripts, pictures and fonts beside it, no network, and is read again when it changes.",
    },
  ],
  handler: async (ctx) => {
    const [view, url, path] = [ctx.args.str("view"), ctx.args.str("url"), ctx.args.str("path")]
    if (path === undefined) return showPanel(ctx, { view, url })
    if (view === "browser" && url !== undefined)
      throw new ApiError("the Browser view takes --url or --path, not both", "BAD_FLAG")
    const seat = await groupSeat(ctx)
    const made = seat && view !== "diff" ? await groupPath(path, view ?? "") : null
    if (made) return showPanel(ctx, { view: "files", path: made })
    const taskId = seat?.me.taskId ?? (await requireTargetTaskId(ctx))
    if (view === "browser") return showPanel(ctx, { view: "files", path: await pageAt(ctx, taskId, path) })
    return showPanel(ctx, { view, url, path: await insideWorktree(ctx, taskId, path, view) })
  },
}
