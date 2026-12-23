import { TEXT_FILE_MAX_BYTES, type TextWrite } from "@sma1lboy/rove-daemon/text-file.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, optText, taskId, text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"

const PATH_MAX = 4_096
const REV_MAX = 64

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

export const textOps: OpTable = {
  "files.text": {
    kind: "read",
    destructive: false,
    wraps: "rove api worktree-text: one text file and its version, where the worktree lives",
    run: (args, { api }) => api.verb("worktree-text", asked(args, "known")),
  },
  "files.save": {
    kind: "write",
    destructive: false,
    wraps: "rove api worktree-write: saves when the file on disk still has the base version",
    async run(args, { api }) {
      const argv = [...asked(args, "base"), flag("text", textBody(args))]
      try {
        return await api.verb("worktree-write", argv)
      } catch (err) {
        if (!(err instanceof BridgeError) || err.code !== "FILE_READ_ONLY") throw err
        return { ...(await api.verb<TextWrite>("worktree-write", [...argv, "--force"])), locked: true }
      }
    },
  },
}
