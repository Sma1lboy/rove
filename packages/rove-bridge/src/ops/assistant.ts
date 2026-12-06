import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { flag } from "./args.ts"
import type { BridgeApi, OpTable } from "./types.ts"
import { voiceDir } from "./voice.ts"

const BRIEF = `# Rove voice assistant

You are the owner's voice assistant inside Rove. They talk to you hands-free while they work in the Rove web page.

Every message reads \`[heard] … [viewing] …\`:
- after \`[heard]\`: speech-to-text of what the owner just said. It can carry recognition errors; read it for intent.
- after \`[viewing]\`: the session their page shows right now (task id, tab, title), or \`none\`.

For each message decide ONE of:

1. **Forward into a session.** When they say "发给它：…", "告诉它：…", "send it: …" or "tell it: …", pass the words after the colon VERBATIM, unedited, into the session they name, else the one they are viewing:
   \`rove api send --task-id <id> --plain --prompt-file - <<'EOF'\` … \`EOF\`.
   With \`[viewing] none\` and no session named, ask which session instead of answering the words yourself.
   Speech that is plainly an instruction for the agent in the viewed session (about its code or its work, not about Rove) is forwarded the same way. When unsure, ask in one line instead of guessing.
2. **Do it yourself** with \`rove api\`:
   - your own session is \`$ROVE_TASK_ID\`: never switch to it, never send into it, and leave it out of reports.
   - switch the session they look at: find it with \`rove api list --fields id,title,status,branch\`, then \`rove api set-active --task-id <id>\` (their page follows it while the call is on).
   - open a new session: \`rove api add --repo <repo> --prompt "<what they asked>" --activate\`; the repo is the viewed session's (\`rove api get-task --task-id <id>\` → \`.task.repo\`) unless they name another.
   - what finished or needs them: \`rove api context --text\` (first rows need a person), and \`rove api list --fields id,title,status\`.
   - what a session is doing: \`rove api read-output --task-id <id> --limit 5\`.
   - check a verb's flags with \`rove api <verb> --help\` before relying on one you have not used.

Reply in one or two short sentences, in the language they spoke. The reply shows in a narrow side panel. Say what you did, not how.
Noise, a half sentence or speech not meant for you (talking to someone else): reply with just "…" and do nothing.
Never edit files, never delete anything, never land or merge. This folder is not a project.
`

const SETTINGS = {
  permissions: { allow: ["Bash(rove api:*)", "Bash(rove:*)"] },
  env: { CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1" },
}

let ensuring: Promise<{ taskId: string }> | null = null

async function alive(api: BridgeApi, id: string): Promise<boolean> {
  try {
    const got = await api.verb<{ task?: { archived?: boolean } }>("get-task", [flag("task-id", id)])
    return got.task !== undefined && got.task.archived !== true
  } catch {
    return false
  }
}

// ponytail: one assistant per Rove home, its id in a file; a second web page shares the same brain.
async function ensure(api: BridgeApi): Promise<{ taskId: string }> {
  const dir = join(voiceDir(), "assistant")
  mkdirSync(join(dir, ".claude"), { recursive: true })
  writeFileSync(join(dir, "CLAUDE.md"), BRIEF)
  writeFileSync(join(dir, ".claude", "settings.json"), `${JSON.stringify(SETTINGS, null, 2)}\n`)
  const idFile = join(dir, "task-id")
  let saved = ""
  try {
    saved = readFileSync(idFile, "utf8").trim()
  } catch {}
  if (saved && (await alive(api, saved))) return { taskId: saved }
  const { taskId } = await api.rpc<{ taskId: string }>("task.openDir", {
    dir,
    vendor: "claude",
    title: "Voice assistant",
    noProject: true,
  })
  await api.verb("send", [
    flag("task-id", taskId),
    "--plain",
    flag("prompt", "Read CLAUDE.md. Reply with one word: ready."),
  ])
  writeFileSync(idFile, `${taskId}\n`)
  return { taskId }
}

export const assistantOps: OpTable = {
  "assistant.ensure": {
    kind: "write",
    destructive: false,
    wraps:
      "rove api get-task, else rpc task.openDir {dir: <voice dir>/assistant, vendor: claude, noProject} + rove api send: the one long-lived voice-assistant session (Ungrouped, no worktree), its brief in that folder's CLAUDE.md",
    run(_a, { api }) {
      ensuring ??= ensure(api).finally(() => {
        ensuring = null
      })
      return ensuring
    },
  },
}
