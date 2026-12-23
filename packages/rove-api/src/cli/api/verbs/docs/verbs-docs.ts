import { simpleRpc } from "../../handlers/handler-helpers.ts"
import { F } from "../flags.ts"
import type { VerbSpec } from "../types.ts"
import { resolveTarget } from "../verbs-edit.ts"

export const DOC_LIST_VERB: VerbSpec = {
  name: "doc-list",
  brief: "List the project's shared documents and the folder they are in.",
  group: "read",
  summary:
    "List the documents every session of a project shares, whatever worktree or engine it runs in. Returns { dir, docs[{ name, path, size, modifiedAt }] }, newest first, with absolute paths. They are plain Markdown files outside every worktree: read and edit them at `path` with your own file tools, and add one by writing a new .md file into `dir` (it may not exist before the first document; subfolders are not listed). Without --task-id it lists your own session's project. Runs where the session runs, so a session on another registered machine lists that machine's documents. `DOC_NO_PROJECT` for a session with no folder.",
  flags: [F.taskId(false)],
  handler: async (ctx) => simpleRpc(ctx, "doc.list", { taskId: await resolveTarget(ctx, "doc-list") }),
}
