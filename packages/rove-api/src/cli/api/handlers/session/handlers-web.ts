import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { openDaemonSession } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { refused } from "../../runtime/file-limit.ts"
import { requestDesktopBrowser } from "../../runtime/web-ipc.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { parseJsonFlag } from "../handler-helpers.ts"
import { showPanel } from "./handlers-panel.ts"

const WEB_ACTIONS = ["tab", "nav", "snap", "batch", "eval", "fetch", "handoff", "screenshot"] as const
type WebAction = (typeof WEB_ACTIONS)[number]

const TAB_ACTIONS = ["list", "new", "close", "focus", "handoff"] as const
type TabAction = (typeof TAB_ACTIONS)[number]

const NAV_GO = ["back", "forward", "reload"] as const
const WEB_BOOL_FLAGS = new Set(["interactive", "await", "pretty", "help", "envelope", "background", "force"])
const SINGLE_POS_FLAG: Partial<Record<WebAction, string>> = {
  handoff: "--id",
  eval: "--expr",
  batch: "--steps",
  fetch: "--url",
  screenshot: "--out",
}

export function normalizeWebArgv(argv: readonly string[]): readonly string[] {
  const first = argv[0]
  if (!first || first.startsWith("-")) return argv
  if (!(WEB_ACTIONS as readonly string[]).includes(first)) return argv
  const action = first as WebAction
  const positionals: string[] = []
  const flags: string[] = []

  for (let i = 1; i < argv.length; i++) {
    const tok = argv[i]!
    if (tok === "-h" || tok.startsWith("--")) {
      flags.push(tok)
      if (tok !== "-h" && !tok.includes("=")) {
        const key = tok.slice(2)
        const next = argv[i + 1]
        if (next !== undefined && !next.startsWith("--")) {
          if (!WEB_BOOL_FLAGS.has(key) || next === "true" || next === "false" || next === "1" || next === "0") {
            flags.push(next)
            i += 1
          }
        }
      }
    } else {
      positionals.push(tok)
    }
  }

  const out: string[] = ["--action", action]
  const [p0, p1, ...restPos] = positionals
  if (action === "tab") {
    if (p0) out.push("--tab-action", p0)
    if (p1) {
      if (p0 === "new") out.push("--url", p1)
      else if (p0 === "close" || p0 === "focus" || p0 === "handoff") out.push("--id", p1)
      else out.push(p1)
    }
    out.push(...restPos)
  } else if (action === "nav") {
    if (p0) out.push((NAV_GO as readonly string[]).includes(p0) ? "--go" : "--url", p0)
    if (p1) out.push(p1)
    out.push(...restPos)
  } else if (SINGLE_POS_FLAG[action]) {
    if (p0) out.push(SINGLE_POS_FLAG[action]!, p0)
    if (p1) out.push(p1)
    out.push(...restPos)
  } else {
    out.push(...positionals)
  }

  out.push(...flags)
  return out
}

function readBatchSteps(ctx: VerbContext): unknown[] {
  const inline = ctx.args.str("steps")
  const file = ctx.args.str("steps-file")
  if (inline && file) throw new ApiError("pass either --steps or --steps-file, not both", "BAD_FLAG", helpStep("web"))
  let raw = inline
  if (file) {
    if (!ctx.caller.cli && file === "-") {
      throw new ApiError("--steps-file - requires CLI stdin", "BAD_FLAG", helpStep("web"))
    }
    try {
      raw = file === "-" ? readFileSync(0, "utf8") : ctx.args.readSent(resolve(expandTilde(file)))
    } catch (err) {
      throw new ApiError(
        `could not read --steps-file ${file}: ${err instanceof Error ? err.message : String(err)}`,
        "BAD_FLAG",
        helpStep("web"),
      )
    }
  }
  if (!raw) throw new ApiError("batch requires --steps JSON (or --steps-file PATH)", "MISSING_FLAG", helpStep("web"))
  const parsed = parseJsonFlag<unknown>(raw, file ? "steps-file" : "steps", "web")
  if (!Array.isArray(parsed)) {
    throw new ApiError("batch steps must be a JSON array", "BAD_FLAG", helpStep("web"))
  }
  if (parsed.some((step) => step?.out !== undefined)) refuseOutput(ctx)
  return parsed.map((step) => (step?.action === "upload" ? withUploadPaths(ctx, step) : step))
}

function withUploadPaths(ctx: VerbContext, step: { files?: unknown }): unknown {
  const limit = ctx.caller.insideWorktree
  if (limit !== undefined) throw refused("a file on this computer cannot be uploaded to a web page", limit)
  const files = step.files
  if (!Array.isArray(files) || files.length === 0 || files.some((file) => typeof file !== "string" || !file)) {
    throw new ApiError("an upload step requires files: an array of paths", "BAD_FLAG", helpStep("web"))
  }
  const paths = files.map((file: string) => expandTilde(file))
  if (!ctx.caller.cli && paths.some((path) => !isAbsolute(path))) {
    throw new ApiError("an upload step needs absolute paths here", "BAD_FLAG", helpStep("web"))
  }
  return { ...step, files: paths.map((path) => resolve(path)) }
}

function checkUploads(reply: unknown): unknown {
  const { results } = (reply ?? {}) as { results?: { action?: string; ok?: boolean; value?: unknown }[] }
  if (results?.some((step) => step.action === "upload" && step.ok && !step.value)) {
    throw new ApiError("this Rove Desktop cannot upload files yet, so nothing was uploaded: update it", "BROWSER_ERROR")
  }
  return reply
}

function refuseOutput(ctx: VerbContext): void {
  const limit = ctx.caller.insideWorktree
  if (limit !== undefined) throw refused("a screenshot cannot be saved to a path you choose (leave out `out`)", limit)
}

function handleWebTab(
  ctx: VerbContext,
  id: string | undefined,
  taskId: string | undefined,
  timeoutMs: number | undefined,
  rpcOpts: { timeoutMs: number } | undefined,
): Promise<unknown> {
  const sub = (ctx.args.str("tab-action") ?? "list") as TabAction
  if (sub === "list") return requestDesktopBrowser("tab.list", { taskId }, rpcOpts)
  if (sub === "new") {
    const background = ctx.args.bool("background") === true
    return requestDesktopBrowser(
      "tab.new",
      {
        url: ctx.args.str("url"),
        taskId,
        owner: ctx.args.str("owner"),
        waitUntil: ctx.args.str("wait-until"),
        timeoutMs,
        ...(background ? { background: true } : {}),
      },
      rpcOpts,
    )
  }
  if (sub === "close") return requestDesktopBrowser("tab.close", { id, taskId }, rpcOpts)
  if (sub === "focus") return requestDesktopBrowser("tab.focus", { id, taskId }, rpcOpts)
  return requestDesktopBrowser(
    "tab.handoff",
    { id, taskId, owner: ctx.args.str("owner"), reason: ctx.args.str("reason") },
    rpcOpts,
  )
}

function handleWebFetch(
  ctx: VerbContext,
  id: string | undefined,
  taskId: string | undefined,
  rpcOpts: { timeoutMs: number } | undefined,
): Promise<unknown> {
  const url = ctx.args.str("url")
  if (!url) throw new ApiError("fetch requires --url", "MISSING_FLAG", helpStep("web"))
  const headersRaw = ctx.args.str("headers")
  const headers = headersRaw ? parseJsonFlag<unknown>(headersRaw, "headers", "web") : undefined
  if (headers !== undefined && (typeof headers !== "object" || headers === null || Array.isArray(headers))) {
    throw new ApiError("--headers must be a JSON object", "BAD_FLAG", helpStep("web"))
  }
  return requestDesktopBrowser(
    "fetch",
    {
      id,
      taskId,
      url,
      method: ctx.args.str("method"),
      ...(headers ? { headers } : {}),
      ...(ctx.args.str("body") !== undefined ? { body: ctx.args.str("body") } : {}),
    },
    rpcOpts,
  )
}

async function handleWebScreenshot(
  ctx: VerbContext,
  id: string | undefined,
  taskId: string | undefined,
  rpcOpts: { timeoutMs: number } | undefined,
): Promise<unknown> {
  const out = ctx.args.str("out")
  if (out !== undefined) refuseOutput(ctx)
  const res = await requestDesktopBrowser("screenshot", { id, taskId, ...(out ? { out } : {}) }, rpcOpts)
  if (!res || typeof res !== "object") return res
  const rec = res as Record<string, unknown>
  if (typeof rec.path === "string" && rec.path.length > 0) return res
  const encoded =
    typeof rec.pngBase64 === "string" ? rec.pngBase64 : typeof rec.base64 === "string" ? rec.base64 : undefined
  if (!encoded) return res
  const dest = out ?? join(tmpdir(), `rove-web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, Buffer.from(encoded, "base64"))
  const { pngBase64: _p, base64: _b, ...rest } = rec
  return { ...rest, path: dest }
}

async function navInWeb(ctx: VerbContext, url: string, err: unknown): Promise<unknown> {
  if (!(err instanceof ApiError) || err.code !== "DESKTOP_UNAVAILABLE") throw err
  const session = ctx.client ? null : await openDaemonSession()
  try {
    const { note, ...shown } = await showPanel(session ? { ...ctx, client: session.client } : ctx, {
      view: "browser",
      url,
    })
    const ignored = ["wait-until", "timeout", "force"]
      .filter((flag) => ctx.args.str(flag) !== undefined)
      .map((flag) => `--${flag}`)
    return {
      note: [
        shown.shown === 0 && Number(shown.phones) > 0
          ? `Rove Desktop is not running and not needed. The page is ${note}.`
          : `Rove Desktop is not running, so this went to Rove Web's Browser panel: ${note}.`,
        "The other `web` commands work only in Rove Desktop.",
        ...(ignored.length > 0 ? [`Not used there: ${ignored.join(", ")}.`] : []),
      ].join(" "),
      ...shown,
    }
  } finally {
    session?.close()
  }
}

async function handleWeb(ctx: VerbContext): Promise<unknown> {
  const action = ctx.args.requireEnum<WebAction>("action")
  const id = ctx.args.str("id")
  const taskId = ctx.args.str("task-id") || process.env.ROVE_TASK_ID?.trim() || undefined
  const timeoutMs = ctx.args.int("timeout")
  const background = ctx.args.bool("background") === true
  const force = ctx.args.bool("force") === true
  const rpcOpts = timeoutMs !== undefined ? { timeoutMs: Math.max(timeoutMs + 2_000, 5_000) } : undefined

  switch (action) {
    case "tab":
      return handleWebTab(ctx, id, taskId, timeoutMs, rpcOpts)
    case "handoff":
      return requestDesktopBrowser(
        "tab.handoff",
        { id, taskId, owner: ctx.args.str("owner"), reason: ctx.args.str("reason") },
        rpcOpts,
      )
    case "nav": {
      const url = ctx.args.str("url")
      const go = ctx.args.str("go")
      if (!url && !go)
        throw new ApiError("nav requires --url or --go back|forward|reload", "MISSING_FLAG", helpStep("web"))
      const opened = requestDesktopBrowser(
        "nav",
        {
          id,
          taskId,
          url,
          go,
          waitUntil: ctx.args.str("wait-until"),
          timeoutMs,
          ...(background ? { background: true } : {}),
          ...(force ? { force: true } : {}),
        },
        rpcOpts,
      )
      return url && !go && !id && !background ? opened.catch((err) => navInWeb(ctx, url, err)) : opened
    }
    case "snap":
      return requestDesktopBrowser(
        "snap",
        {
          id,
          taskId,
          interactive: ctx.args.bool("interactive") === true,
          root: ctx.args.str("root"),
          maxNodes: ctx.args.int("max-nodes"),
        },
        rpcOpts,
      )
    case "eval": {
      const expr = ctx.args.str("expr")
      if (!expr) throw new ApiError("eval requires --expr", "MISSING_FLAG", helpStep("web"))
      return requestDesktopBrowser(
        "eval",
        { id, taskId, expr, awaitPromise: ctx.args.bool("await") !== false, ...(force ? { force: true } : {}) },
        rpcOpts,
      )
    }
    case "batch":
      return checkUploads(
        await requestDesktopBrowser(
          "batch",
          { id, taskId, steps: readBatchSteps(ctx), ...(force ? { force: true } : {}) },
          rpcOpts,
        ),
      )
    case "fetch":
      return handleWebFetch(ctx, id, taskId, rpcOpts)
    case "screenshot":
      return handleWebScreenshot(ctx, id, taskId, rpcOpts)
  }
}

export const WEB_VERB: VerbSpec = {
  name: "web",
  brief: "Drive the desktop app's side-panel browser: open, click, type, read, screenshot.",
  group: "drive",
  offline: true,
  summary:
    "Drive `rove-desktop`'s native `WebContentsView` side-panel browser over local IPC: `nav` (opens/reuses task tab and auto-reveals once; pass `--background` to stay hidden), `tab` (list/new/close/focus/handoff; `--id` optional on focus/close), `snap` (compact accessibility/interactive snapshot with `@eN` refs), `batch` (multi-step actions), `screenshot` (capture PNG), `eval`, `fetch` (authenticated via the tab's persistent session), and `handoff` (pass a live logged-in tab between human and agent). Accepts positional shorthand (`rove api web nav http://localhost:5173`, `rove api web screenshot`) or `--action`. Without `rove-desktop`, `nav <url>` shows the page in Rove Web like `panel-show --view browser` and its `note` says so; the rest, and `nav` with `--id`, `--background` or `--go`, fails with `DESKTOP_UNAVAILABLE`.",
  flags: [
    {
      name: "action",
      type: "enum",
      values: WEB_ACTIONS,
      required: true,
      placeholder: "SUBCMD",
      description:
        "Browser command: tab, nav, snap, batch, eval, fetch, handoff, or screenshot (also accepted positionally).",
    },
    {
      name: "tab-action",
      type: "enum",
      values: TAB_ACTIONS,
      default: "list",
      description: "With `tab`: list, new, close, focus, or handoff (also accepted as second positional arg).",
    },
    {
      name: "id",
      type: "string",
      placeholder: "ID",
      description: "Target browser tab id (e.g. b-1 from `tab list`). Defaults to the task's or active browser tab.",
    },
    F.taskId(false),
    {
      name: "url",
      type: "string",
      placeholder: "URL",
      description: "HTTP(S) address for `nav`, `tab new`, or `fetch` (relative URLs allowed for `fetch`).",
    },
    {
      name: "go",
      type: "enum",
      values: NAV_GO,
      description: "With `nav`: real Chromium history step (`back`, `forward`) or `reload`.",
    },
    {
      name: "wait-until",
      type: "enum",
      values: ["load", "domcontentloaded", "none"],
      default: "load",
      description: "With `nav` / `tab new`: wait for `load`, `domcontentloaded`, or return immediately (`none`).",
    },
    {
      name: "interactive",
      type: "bool",
      description: "With `snap`: include only interactive elements (buttons, links, inputs, tabs, controls).",
    },
    {
      name: "root",
      type: "string",
      placeholder: "@eN",
      description: "With `snap`: scope the snapshot to the subtree rooted at ref `@eN` from a prior `snap`.",
    },
    {
      name: "max-nodes",
      type: "int",
      placeholder: "N",
      description: "With `snap`: maximum nodes returned (default 250, cap 1000).",
    },
    {
      name: "expr",
      type: "string",
      placeholder: "JS",
      description: "With `eval`: JavaScript expression evaluated in the live page (awaited by default).",
    },
    {
      name: "await",
      type: "bool",
      default: "true",
      description: "With `eval`: await returned Promises (`--await false` disables).",
    },
    {
      name: "steps",
      type: "string",
      file: "output",
      placeholder: "JSON",
      description:
        "With `batch`: JSON array of steps ({action: nav|click|fill|type|press|select|check|upload|hover|focus|scroll|wait|eval|snap, ...}).",
    },
    {
      name: "steps-file",
      type: "string",
      file: "sent",
      placeholder: "PATH",
      description: "With `batch`: read the JSON steps array from PATH (`-` = stdin).",
    },
    {
      name: "method",
      type: "string",
      default: "GET",
      placeholder: "VERB",
      description: "With `fetch`: HTTP method (GET, POST, PUT, PATCH, DELETE, HEAD).",
    },
    {
      name: "headers",
      type: "string",
      placeholder: "JSON",
      description: "With `fetch`: JSON object of request headers.",
    },
    {
      name: "body",
      type: "string",
      placeholder: "TEXT",
      description: "With `fetch`: request body string.",
    },
    {
      name: "owner",
      type: "enum",
      values: ["human", "agent"],
      description: "With `handoff` / `tab handoff` / `tab new`: set tab owner (handoff toggles when omitted).",
    },
    {
      name: "reason",
      type: "string",
      placeholder: "TEXT",
      description: "With `handoff` / `tab handoff`: short note shown when handing control over.",
    },
    {
      name: "out",
      type: "string",
      file: "output",
      placeholder: "PATH",
      description: "With `screenshot`: destination PNG path (defaults to a temp PNG when omitted).",
    },
    {
      name: "background",
      type: "bool",
      description: "With `nav` / `tab new`: load in the background without auto-revealing the Browser panel.",
    },
    {
      name: "force",
      type: "bool",
      description:
        "With mutating actions (`nav`, `batch`, `eval`): override human ownership when the user holds the tab.",
    },
    {
      name: "timeout",
      type: "int",
      placeholder: "MS",
      description: "Timeout in milliseconds for navigation or IPC calls.",
    },
  ],
  handler: handleWeb,
}
