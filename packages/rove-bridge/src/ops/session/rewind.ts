import { BridgeError } from "../../transport/protocol.ts"
import { flag, optOneOf, optText, tabId, taskId, text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"

const REF = /^[A-Za-z0-9@._/:-]{1,256}$/

const inTab = (args: Args): string[] => [flag("task-id", taskId(args)), flag("tab", tabId(args))]

function where(args: Args): string[] {
  const argv = inTab(args)
  const [message, undo] = [optText(args, "message", 256), optText(args, "undo", 64)]
  if ((message === undefined) === (undo === undefined)) throw new BridgeError("BAD_ARGS", "pass message or undo")
  if (!REF.test(message ?? undo ?? "")) throw new BridgeError("BAD_ARGS", "that is not a message or rewind id")
  argv.push(message === undefined ? flag("undo", undo ?? "") : flag("message", message))
  if (args.includeHand === true) argv.push("--include-hand")
  return argv
}

export const rewindOps: OpTable = {
  "chat.fork": {
    kind: "write",
    destructive: false,
    wraps: "rove api fork-from (a new session from a message, with the files as they were then)",
    run(args, { api }) {
      const message = text(args, "message", 256)
      if (!REF.test(message)) throw new BridgeError("BAD_ARGS", "that is not a message id")
      return api.verb("fork-from", [
        ...inTab(args),
        flag("message", message),
        ...(args.through === true ? ["--through"] : []),
      ])
    },
  },
  "chat.rewindPreview": {
    kind: "read",
    destructive: false,
    wraps: "rove api rewind-preview (what going back to before a message would take back)",
    run: (args, { api }) => api.verb("rewind-preview", where(args)),
  },
  "chat.rewind": {
    kind: "write",
    destructive: true,
    wraps: "rove api rewind (a session's files and conversation back to before a message, or that undone)",
    run(args, { api }) {
      const only = optOneOf(args, "only", ["files", "conversation"] as const)
      const expect = optText(args, "expect", 64)
      return api.verb("rewind", [
        ...where(args),
        ...(only ? [flag("only", only)] : []),
        ...(expect ? [flag("expect", expect)] : []),
      ])
    },
  },
}
