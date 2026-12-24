import { TEXT_ENCODINGS } from "@sma1lboy/rove-daemon/text-encoding.ts"
import { EDIT_MAX_BYTES, TEXT_FILE_MAX_BYTES, type TextWrite } from "@sma1lboy/rove-daemon/text-file.ts"
import { BridgeError, optInt } from "../../transport/protocol.ts"
import { flag, optOneOf, optText, taskId, text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"
import { lacksFlag, machineTooOld } from "./older-rove.ts"

const PATH_MAX = 4_096
const REV_MAX = 64
const ID_MAX = 64

export function textBody(args: Args): string {
  if (typeof args.text !== "string") throw new BridgeError("BAD_ARGS", "text must be a string")
  if (args.text.length > TEXT_FILE_MAX_BYTES) throw new BridgeError("TOO_LARGE", "the text is over 4 MB")
  return args.text
}

const asked = (args: Args, rev: string): string[] => {
  const known = optText(args, rev, REV_MAX)
  return [
    flag("task-id", taskId(args)),
    flag("path", text(args, "path", PATH_MAX)),
    ...(known ? [flag(rev, known)] : []),
  ]
}

const given = (args: Args, count: string): string[] => {
  const chars = optInt(args, count, 0, EDIT_MAX_BYTES)
  const encoding = optOneOf(args, "encoding", TEXT_ENCODINGS)
  return [
    ...(chars === undefined ? [] : [flag(count, chars)]),
    ...(encoding === undefined ? [] : [flag("encoding", encoding)]),
  ]
}

export const textOps: OpTable = {
  "files.text": {
    kind: "read",
    destructive: false,
    wraps: "rove api worktree-text: one text file and its version, a long one in parts, where the worktree lives",
    async run(args, { api }) {
      const argv = asked(args, "known")
      try {
        return await api.verb("worktree-text", [...argv, ...given(args, "from")])
      } catch (err) {
        if (!lacksFlag(err, "from", "encoding")) throw err
        if (args.encoding !== undefined || args.from) machineTooOld(err)
        return api.verb("worktree-text", argv)
      }
    },
  },
  "files.save": {
    kind: "write",
    destructive: false,
    wraps: "rove api worktree-write: saves when the file on disk still has the base version, a long text in parts",
    async run(args, { api }) {
      const staged = optText(args, "staged", ID_MAX)
      const parts = [...given(args, "offset"), ...(staged ? [flag("staged", staged)] : [])]
      const argv = [...asked(args, "base"), ...parts, flag("text", textBody(args)), ...(args.more ? ["--more"] : [])]
      try {
        return await api.verb("worktree-write", argv)
      } catch (err) {
        if (lacksFlag(err, "offset", "staged", "more", "encoding")) machineTooOld(err)
        if (!(err instanceof BridgeError) || err.code !== "FILE_READ_ONLY") throw err
        return { ...(await api.verb<TextWrite>("worktree-write", [...argv, "--force"])), locked: true }
      }
    },
  },
}
