/**
 * Terminal-tab ops: per-tab state, rename, interrupt, handoff/fork, "ask the engine for a PR",
 * and file attachments. Each op wraps one `rove api` verb, one daemon RPC or one pure
 * Rove helper; the helpers that touch the filesystem or the engine transcripts are injected
 * so tests can fake them.
 */

import { randomBytes } from "node:crypto"
import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname, extname, join } from "node:path"
import { sendFileToMachine } from "@sma1lboy/rove-client/machines/send-file.ts"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import {
  type ChatForkPlan,
  liveSourceProtocol,
  planWorktreeHandoff,
} from "@sma1lboy/rove-core/engine/session-handoff-plan.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import { buildPRPrompt } from "@sma1lboy/rove-core/github/pr-prompt.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import { requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { initialTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-lifecycle.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { BridgeError, optInt, optStr, str } from "../protocol.ts"
import { absPath, flag, optText, sendReason, tabId, taskId, text } from "./args.ts"
import { taskOpDeps } from "./tasks-shared.ts"
import type { Args, OpTable } from "./types.ts"

/** The types an engine reads as an image or a PDF: stored only when the bytes start like one. Any other file is stored as it is. */
const ATTACHMENT_TYPES = {
  "image/png": { ext: "png", kind: "image", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", kind: "image", magic: [0xff, 0xd8, 0xff] },
  "image/gif": { ext: "gif", kind: "image", magic: [0x47, 0x49, 0x46, 0x38] },
  "image/webp": { ext: "webp", kind: "image", magic: [0x52, 0x49, 0x46, 0x46] },
  "application/pdf": { ext: "pdf", kind: "pdf", magic: [0x25, 0x50, 0x44, 0x46] },
} as const

type AttachmentMime = keyof typeof ATTACHMENT_TYPES

/** Raw bytes of one frame; base64 plus the frame stays well under the socket's 8 MiB cap. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

/** A whole file sent in parts (`attachment.part`). */
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024

/** An upload nobody finished: its part file goes when the next upload starts. */
const STALE_PART_MS = 24 * 60 * 60 * 1000

/** Same cap the TUI's attempts chip uses. */
const MAX_ATTEMPTS = 5

const PROMPT_MAX = 100_000

/** Everything with side effects outside the daemon, injectable for tests. */
export interface TerminalOpDeps {
  attachmentsDir(): string
  now(): Date
  nonce(): string
  writeFile(path: string, bytes: Uint8Array): void
  /** Copies a stored file to a registered machine; resolves to its path there. */
  sendToMachine(alias: string, path: string): Promise<string>
  /** The persisted tab (carries `sessionId`), if the snapshot has it. */
  readTab(taskId: string, tabId: string): TerminalTab | undefined
  planHandoff(active: TerminalTab, source: VendorId, worktree: string, taskTitle?: string): Promise<ChatForkPlan>
  prPrompt(worktree: string): Promise<string>
}

const realDeps: TerminalOpDeps = {
  attachmentsDir: promptAttachmentsDir,
  now: () => new Date(),
  nonce: () => randomBytes(4).toString("hex"),
  writeFile(path, bytes) {
    mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 })
    writeFileSync(path, bytes, { mode: 0o600 })
  },
  sendToMachine: (alias, path) => sendFileToMachine(requireMachine(alias), path),
  readTab(task, tab) {
    const snapshot = loadStateFile()[terminalTabsKey(task)] as { tabs?: TerminalTab[] } | undefined
    return snapshot?.tabs?.find((t) => t.id === tab)
  },
  planHandoff: planWorktreeHandoff,
  prPrompt: buildPRPrompt,
}

/** A branch name git would accept and no flag parser could read as an option. */
function gitRef(args: Args, name: string): string {
  const v = args[name]
  const ok =
    typeof v === "string" &&
    v.length <= 200 &&
    /^[A-Za-z0-9][A-Za-z0-9._/@+-]*$/.test(v) &&
    !v.includes("..") &&
    !v.includes("//") &&
    !v.endsWith("/") &&
    !v.endsWith(".") &&
    !v.endsWith(".lock") &&
    !v.includes("@{")
  if (!ok) throw new BridgeError("BAD_ARGS", `${name} is not a branch name`)
  return v
}

/** An engine id as `engine-list` reports it; never a command line. */
function engineId(args: Args, name = "engine"): string | undefined {
  const v = optStr(args, name)
  if (v === undefined) return undefined
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(v)) throw new BridgeError("BAD_ARGS", `${name} is not an engine id`)
  return v
}

/** One line only: a tab name cannot carry a newline into the strip. */
function tabTitle(args: Args): string {
  const title = text(args, "title", 80).trim()
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(title)) throw new BridgeError("BAD_ARGS", "title must be one line")
  return title
}

async function worktreeOf(api: { verb<T>(n: string, a: readonly string[]): Promise<T> }, id: string) {
  const res = await api.verb<{ task: SerializedTask }>("get-task", [flag("task-id", id)])
  if (!res.task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${id} has no worktree yet`)
  return { task: res.task, worktree: res.task.worktreePath }
}

/** The extension a file keeps on disk: its own when it is a plain one, never a path. */
function plainExt(name: string | undefined): string {
  return /\.([A-Za-z0-9]{1,10})$/.exec(name ?? "")?.[1]?.toLowerCase() ?? "bin"
}

/** The file's own name without its extension, cut down to what is safe in a path and needs no quoting in a shell. */
function plainStem(name: string | undefined): string {
  return (name ?? "")
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
}

/** The image/PDF type a file claims, by its mime or else its extension. */
function claimedType(mime: string | undefined, ext: string): AttachmentMime | undefined {
  if (mime !== undefined && Object.hasOwn(ATTACHMENT_TYPES, mime)) return mime as AttachmentMime
  const wanted = ext === "jpeg" ? "jpg" : ext
  return (Object.keys(ATTACHMENT_TYPES) as AttachmentMime[]).find((m) => ATTACHMENT_TYPES[m].ext === wanted)
}

/** Does `bytes` start like the declared type? A phone's label is not evidence. */
export function matchesMagic(mime: AttachmentMime, bytes: Uint8Array): boolean {
  const { magic } = ATTACHMENT_TYPES[mime]
  if (bytes.length < magic.length || !magic.every((b, i) => bytes[i] === b)) return false
  // RIFF is also WAV/AVI; WebP names itself at byte 8.
  return mime !== "image/webp" || Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP"
}

/** Where a file is stored and what it claims to be, from its `name` and `mime`. */
function attachmentTarget(a: Args, deps: TerminalOpDeps) {
  const name = optStr(a, "name")
  const ext = plainExt(name)
  const stem = plainStem(name)
  const claimed = claimedType(optStr(a, "mime"), ext)
  const type = claimed ? ATTACHMENT_TYPES[claimed] : { ext, kind: "file" as const }
  const stamp = deps.now().toISOString().slice(0, 10).replaceAll("-", "")
  const path = join(deps.attachmentsDir(), `attach-${stamp}-${deps.nonce()}${stem ? `-${stem}` : ""}.${type.ext}`)
  return { claimed, type, path }
}

/**
 * The path the agent reads the stored file at: on the machine `task` lives on or `machine` names
 * when that is another one, where the file is copied first.
 */
async function pathForAgent(
  a: Args,
  api: { machineOf?(taskId: string): string | undefined },
  deps: TerminalOpDeps,
  path: string,
): Promise<string> {
  const task = optStr(a, "task")
  const alias = task !== undefined ? api.machineOf?.(task) : optStr(a, "machine")
  if (alias === undefined) return path
  try {
    return await deps.sendToMachine(alias, path)
  } catch (err) {
    throw new BridgeError("MACHINE_UNREACHABLE", `could not copy the file to ${alias}: ${errorMessage(err)}`)
  }
}

/** The bytes of one frame's `data`. */
function attachmentBytes(a: Args): Buffer {
  const encoded = str(a, "data")
  // Bound the work before decoding: base64 is 4 bytes per 3.
  if (encoded.length > Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 4) {
    throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_ATTACHMENT_BYTES} bytes`)
  }
  const bytes = Buffer.from(encoded, "base64")
  if (bytes.length === 0) throw new BridgeError("BAD_ARGS", "data is empty")
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_ATTACHMENT_BYTES} bytes`)
  }
  return bytes
}

/** Enough of a file's start to read its magic number. */
function headOf(path: string): Uint8Array {
  const head = Buffer.alloc(16)
  const fd = openSync(path, "r")
  try {
    return head.subarray(0, readSync(fd, head, 0, head.length, 0))
  } finally {
    closeSync(fd)
  }
}

function removeStaleParts(dir: string, now: number): void {
  for (const name of readdirSync(dir)) {
    if (!/^upload-[0-9a-f]+\.part$/.test(name)) continue
    const path = join(dir, name)
    const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs
    if (at !== undefined && now - at > STALE_PART_MS) rmSync(path, { force: true })
  }
}

export function terminalOps(deps: TerminalOpDeps = realDeps): OpTable {
  return {
    "tab.states": {
      kind: "read",
      destructive: false,
      wraps: "daemon RPC debug.inspect (activity.tabs of one task)",
      async run(a, { api }) {
        const id = taskId(a)
        const res = await api.rpc<{
          activity?: { tabs?: Record<string, Record<string, { state?: unknown; at?: unknown }>> }
        }>("debug.inspect")
        const tabs: Record<string, { state: string; at: number }> = {}
        for (const [tab, entry] of Object.entries(res?.activity?.tabs?.[id] ?? {})) {
          if (typeof entry?.state === "string" && typeof entry.at === "number") {
            tabs[tab] = { state: entry.state, at: entry.at }
          }
        }
        return { tabs }
      },
    },

    "tab.rename": {
      kind: "write",
      destructive: false,
      wraps: "rove api update --tab",
      async run(a, { api }) {
        await api.verb("update", [flag("task-id", taskId(a)), flag("tab", tabId(a)), flag("title", tabTitle(a))])
        return {}
      },
    },

    "tab.interrupt": {
      kind: "write",
      destructive: false,
      wraps: "rove api interrupt",
      async run(a, { api }) {
        const argv = [flag("task-id", taskId(a))]
        if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
        await api.verb("interrupt", argv)
        return {}
      },
    },

    "tab.forkTask": {
      kind: "write",
      destructive: false,
      wraps: "rove api add --fork (one attempt, from the task's branch), else --base-branch (--count for attempts)",
      async run(a, { api }) {
        const count = optInt(a, "count", 1, MAX_ATTEMPTS) ?? 1
        const repo = absPath(a, "repo")
        const baseBranch = gitRef(a, "baseBranch")
        const prompt = text(a, "prompt", PROMPT_MAX)
        const engine = engineId(a)
        const title = optText(a, "title", 200)
        type Added = { taskId?: string; groupId?: string; tasks?: ReadonlyArray<{ taskId: string }> }
        const tail = [flag("prompt", prompt), ...(engine ? [flag("command", engine)] : [])]
        // A clone of the source task carries its uncommitted work; a fan-out of attempts cannot share one clone.
        const forkFrom =
          count === 1 && a.forkFrom !== undefined && a.forkFrom !== null ? taskId(a, "forkFrom") : undefined
        let forkRefused: string | undefined
        if (forkFrom) {
          try {
            const res = await api.verb<Added>("add", [
              flag("fork", forkFrom),
              flag("title", title ?? deriveTitleFromPrompt(prompt)),
              ...tail,
            ])
            if (res.taskId) {
              if (engine) taskOpDeps.rememberEngine(engine)
              return { taskIds: [res.taskId], forked: true }
            }
          } catch (err) {
            if (!(err instanceof BridgeError) || err.code !== "FORK_UNSUPPORTED") throw err
            forkRefused = err.message.replace("FORK_UNSUPPORTED: ", "")
          }
        }
        const argv = [flag("repo", repo), flag("base-branch", baseBranch), ...tail]
        if (title) argv.push(flag("title", title))
        if (count > 1) argv.push(flag("count", count))
        const res = await api.verb<Added>("add", argv)
        const taskIds = res.tasks ? res.tasks.map((t) => t.taskId) : res.taskId ? [res.taskId] : []
        if (taskIds.length === 0) throw new BridgeError("ADD_FAILED", "no task was created")
        if (engine) taskOpDeps.rememberEngine(engine)
        // Attempts share the round's id, so the page can open its Compare view.
        return {
          taskIds,
          ...(count > 1 && res.groupId ? { groupId: res.groupId } : {}),
          ...(forkRefused ? { forkRefused } : {}),
        }
      },
    },

    "tab.handoff": {
      kind: "read",
      destructive: false,
      wraps: "planWorktreeHandoff (transcript handoff prompt)",
      async run(a, { api }) {
        const id = taskId(a)
        const tab = tabId(a)
        const { task, worktree } = await worktreeOf(api, id)
        // A snapshot-less tab still has a conversation: the planner falls back to the engine's newest session here.
        const active = deps.readTab(id, tab) ?? (initialTabs().tabs[0] as TerminalTab)
        const tabVendor = ((active.kind === "engine" ? active.vendor : undefined) ?? task.vendor) as VendorId
        const plan = await deps.planHandoff(active, liveSourceProtocol(active, tabVendor), worktree, task.title)
        return plan.kind === "handoff"
          ? { kind: "handoff", prompt: plan.prompt }
          : plan.kind === "no-transcript"
            ? { kind: plan.kind, engine: plan.engine }
            : { kind: plan.kind }
      },
    },

    "tab.requestPR": {
      kind: "write",
      destructive: false,
      wraps: "buildPRPrompt + rove api send --plain",
      async run(a, { api }) {
        const id = taskId(a)
        const { worktree } = await worktreeOf(api, id)
        const argv = [flag("task-id", id), "--plain", flag("prompt", await deps.prPrompt(worktree))]
        if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
        await api.verb("send", argv)
        return {}
      },
    },

    "tab.send": {
      kind: "write",
      destructive: false,
      wraps:
        "rove api send --plain [--queue] (a message typed in the page's composer, pasted and submitted by the engine's own composer; with `queue`, held for a busy tab until its turn ends)",
      async run(a, { api }) {
        const argv = [flag("task-id", taskId(a)), "--plain", flag("prompt", text(a, "prompt", PROMPT_MAX))]
        if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
        if (a.queue === true) argv.push("--queue")
        const res = await api.verb<{
          delivered?: boolean
          queued?: boolean
          queueId?: unknown
          position?: unknown
          reason?: unknown
          targetDetail?: unknown
        }>("send", argv)
        if (res.queued === true) return { delivered: false, queued: true, queueId: res.queueId, position: res.position }
        if (res.delivered === true) return { delivered: true }
        return { delivered: false, reason: sendReason(res.targetDetail ?? res.reason) ?? "not confirmed" }
      },
    },

    "queue.list": {
      kind: "read",
      destructive: false,
      wraps: "rove api queue-list --task-id (prompts held for a busy tab, oldest first)",
      async run(a, { api }) {
        return await api.verb("queue-list", [flag("task-id", taskId(a))])
      },
    },

    "queue.edit": {
      kind: "write",
      destructive: false,
      wraps: "rove api queue-edit --id --prompt (rewrite a held prompt in place)",
      async run(a, { api }) {
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb("queue-edit", [flag("id", id), flag("prompt", str(a, "text"))])
      },
    },

    "queue.cancel": {
      kind: "write",
      destructive: false,
      wraps: "rove api queue-cancel --id (take back a held prompt before it is pasted)",
      async run(a, { api }) {
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb("queue-cancel", [flag("id", id)])
      },
    },

    "attachment.put": {
      kind: "write",
      destructive: false,
      wraps:
        "writes ~/.rove/attachments/<generated name>-<the file's own name> (lib/attachments.ts layout); with `task` on another machine, copies it into that machine's attachments and answers with the path there",
      async run(a, { api }) {
        const target = attachmentTarget(a, deps)
        const bytes = attachmentBytes(a)
        if (target.claimed && !matchesMagic(target.claimed, bytes)) {
          throw new BridgeError("BAD_ARGS", `data is not a ${target.type.ext} file`)
        }
        deps.writeFile(target.path, bytes)
        const path = await pathForAgent(a, api, deps, target.path)
        return { path, kind: target.type.kind, bytes: bytes.length }
      },
    },

    "attachment.get": {
      kind: "read",
      destructive: false,
      wraps: "reads one image in ~/.rove/attachments (real path confined to it, magic bytes checked, 5 MB cap), base64",
      async run(a) {
        const path = absPath(a, "path")
        const mime = claimedType(undefined, extname(path).slice(1).toLowerCase())
        if (!mime || ATTACHMENT_TYPES[mime].kind !== "image") throw new BridgeError("BAD_ARGS", "path is not an image")
        let real: string
        let dir: string
        try {
          real = realpathSync(path)
          dir = realpathSync(deps.attachmentsDir())
        } catch {
          throw new BridgeError("NOT_FOUND", "no such attachment")
        }
        if (dirname(real) !== dir) throw new BridgeError("BAD_ARGS", "path is not a stored attachment")
        if (statSync(real).size > MAX_ATTACHMENT_BYTES) {
          throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_ATTACHMENT_BYTES} bytes`)
        }
        const bytes = readFileSync(real)
        if (!matchesMagic(mime, bytes))
          throw new BridgeError("BAD_ARGS", `file is not a ${ATTACHMENT_TYPES[mime].ext} image`)
        return { base64: bytes.toString("base64") }
      },
    },

    "attachment.part": {
      kind: "write",
      destructive: false,
      wraps: "appends to ~/.rove/attachments/upload-<id>.part; the last part renames it as attachment.put names a file",
      async run(a, { api }) {
        const dir = deps.attachmentsDir()
        const offset = optInt(a, "offset", 0, MAX_UPLOAD_BYTES) ?? 0
        const given = optStr(a, "upload")
        if (given !== undefined && !/^[0-9a-f]{8,32}$/.test(given))
          throw new BridgeError("BAD_ARGS", "upload is not an id")
        const upload = given ?? deps.nonce()
        const part = join(dir, `upload-${upload}.part`)
        const bytes = attachmentBytes(a)
        if (given === undefined) {
          mkdirSync(dir, { recursive: true, mode: 0o700 })
          removeStaleParts(dir, deps.now().getTime())
          writeFileSync(part, "", { mode: 0o600, flag: "wx" })
        }
        const have = statSync(part, { throwIfNoEntry: false })?.size
        if (have === undefined) throw new BridgeError("BAD_ARGS", "no such upload")
        // A part sent twice, or out of turn, must not land in the file.
        if (have !== offset) throw new BridgeError("BAD_ARGS", `the upload stands at ${have}, not ${offset}`)
        const total = have + bytes.length
        if (total > MAX_UPLOAD_BYTES) {
          rmSync(part)
          throw new BridgeError("TOO_LARGE", `attachment is larger than ${MAX_UPLOAD_BYTES} bytes`)
        }
        appendFileSync(part, bytes)
        if (a.done !== true) return { upload, bytes: total }
        const target = attachmentTarget(a, deps)
        if (target.claimed && !matchesMagic(target.claimed, headOf(part))) {
          rmSync(part)
          throw new BridgeError("BAD_ARGS", `data is not a ${target.type.ext} file`)
        }
        renameSync(part, target.path)
        const path = await pathForAgent(a, api, deps, target.path)
        return { path, kind: target.type.kind, bytes: total }
      },
    },
  }
}

export const TERMINAL_OPS: OpTable = terminalOps()
