import type { DocNotice } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { TEXT_FILE_MAX_BYTES } from "@sma1lboy/rove-daemon/text-file.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optText, tabId, taskId, text } from "../args.ts"
import { runTabSend } from "../session/terminal.ts"
import type { Args, BridgeApi, OpContext, OpSpec, OpTable } from "../types.ts"

const NAME_MAX = 200
const PATH_MAX = 4096

function body(args: Args): string {
  if (typeof args.text !== "string") throw new BridgeError("BAD_ARGS", "text must be a string")
  if (args.text.length > TEXT_FILE_MAX_BYTES) throw new BridgeError("TOO_LARGE", "a document is at most 4 MB")
  return args.text
}

async function daemon<T>(api: BridgeApi, name: Parameters<BridgeApi["rpc"]>[0], payload: Record<string, unknown>) {
  try {
    return await api.rpc<T>(name, payload)
  } catch (err) {
    if (err instanceof Error && err.message.includes(`unknown daemon request: ${name}`))
      throw new BridgeError("DOC_UNSUPPORTED", "the Rove this session runs on has no project documents yet: update it")
    throw err
  }
}

const op = (
  name: Parameters<BridgeApi["rpc"]>[0],
  kind: OpSpec["kind"],
  wraps: string,
  payload: (args: Args) => Record<string, unknown>,
  destructive = false,
): OpSpec => ({
  kind,
  destructive,
  wraps: `daemon RPC ${name}: ${wraps}`,
  run: (args, { api }) => daemon(api, name, { taskId: taskId(args), ...payload(args) }),
})

function versionOf(args: Args, name: string): number | undefined {
  const id = args[name]
  if (id === undefined || id === null) return undefined
  if (!Number.isSafeInteger(id) || (id as number) < 1) throw new BridgeError("BAD_ARGS", `${name} is not a version`)
  return id as number
}

function version(args: Args): { version: number } {
  const id = versionOf(args, "version")
  if (id === undefined) throw new BridgeError("BAD_ARGS", "version is required")
  return { version: id }
}

const named = (args: Args) => ({ name: text(args, "name", NAME_MAX) })

async function tellNow(args: Args, ctx: OpContext): Promise<unknown> {
  const session = { taskId: taskId(args), tabId: tabId(args) }
  const notice = await daemon<DocNotice>(ctx.api, "doc.notice", { ...session, ...named(args) })
  if (!notice.text) return { delivered: false, nothing: true }
  const giveBack = () => ctx.api.rpc("doc.notice", { ...session, giveBack: notice.taken }).catch(() => {})
  try {
    const sent = await runTabSend({ ...session, prompt: notice.text, aside: true }, ctx)
    const { delivered, queued } = sent as { delivered?: boolean; queued?: boolean }
    if (!delivered && !queued) await giveBack()
    return sent
  } catch (err) {
    const landed = err instanceof BridgeError && (err.code === "UNCONFIRMED" || err.detail?.spent === true)
    if (!landed) await giveBack()
    throw err
  }
}

export const docOps: OpTable = {
  "doc.list": op("doc.list", "read", "the project's shared documents, where the session runs", () => ({})),
  "doc.read": op("doc.read", "read", "one document's text and hash, or unchanged", (args) => {
    const known = optText(args, "known", 64)
    return { ...named(args), ...(known ? { known } : {}) }
  }),
  "doc.write": op("doc.write", "write", "save when the file on disk still has the base hash", (args) => {
    const base = optText(args, "base", 64)
    return { ...named(args), text: body(args), ...(base ? { base } : {}) }
  }),
  "doc.create": op("doc.create", "write", "add a document, never over an existing one", (args) => ({
    ...named(args),
    text: args.text === undefined ? "" : body(args),
  })),
  "doc.rename": op("doc.rename", "write", "rename a document, never over an existing one", (args) => ({
    ...named(args),
    to: text(args, "to", NAME_MAX),
  })),
  "doc.remove": op("doc.remove", "write", "move a document to the project's trash", named, true),
  "doc.restore": op("doc.restore", "write", "take a document back out of the trash", (args) => ({
    trash: text(args, "trash", 4096),
  })),
  "doc.history": op("doc.history", "read", "one document's versions, or every document with a history", (args) => ({
    ...(args.name === undefined ? {} : named(args)),
  })),
  "doc.changes": op("doc.changes", "read", "what changed between two versions, by paragraph and as a patch", (args) => {
    const from = args.from === null ? null : versionOf(args, "from")
    const to = versionOf(args, "to")
    return { ...named(args), ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) }
  }),
  "doc.version": op("doc.version", "read", "the text of one version", (args) => ({ ...named(args), ...version(args) })),
  "doc.restoreVersion": op("doc.restoreVersion", "write", "write an old version back as a new one", (args) => {
    const base = optText(args, "base", 64)
    return { ...named(args), ...version(args), ...(base ? { base } : {}) }
  }),
  "doc.import": op("doc.import", "write", "copy a file of that computer into the project's documents", (args) => ({
    path: text(args, "path", PATH_MAX),
    ...(args.name === undefined ? {} : named(args)),
  })),
  "doc.exportPreview": op(
    "doc.exportPreview",
    "read",
    "where a copy would go and what it would change there",
    (args) => {
      const path = optText(args, "path", PATH_MAX)
      return { ...named(args), ...(path ? { path } : {}) }
    },
  ),
  "doc.export": op("doc.export", "write", "write a copy when both files are still as they were shown", (args) => {
    const base = optText(args, "base", 64)
    return { ...named(args), path: text(args, "path", PATH_MAX), rev: text(args, "rev", 64), ...(base ? { base } : {}) }
  }),
  "doc.sharePreview": op("doc.sharePreview", "read", "the page sharing would publish, and the link it has", named),
  "doc.share": op("doc.share", "write", "publish the page as it was shown", (args) => ({
    ...named(args),
    rev: text(args, "rev", 64),
  })),
  "doc.follows": op("doc.follows", "read", "the project's sessions, and which of them follow a document", named),
  "doc.follow": op("doc.follow", "write", "tell a session about later changes to a document, or stop", (args) => ({
    ...named(args),
    tabId: tabId(args),
    on: args.on !== false,
    ...(args.why === "quoted" || args.why === "notes" ? { why: args.why } : {}),
  })),
  "doc.tell": {
    kind: "write",
    destructive: false,
    wraps: "daemon RPC doc.notice + tab.send: what changed in a document, sent to a following session as a message now",
    run: tellNow,
  },
}
