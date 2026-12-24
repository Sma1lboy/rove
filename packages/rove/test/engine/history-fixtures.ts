import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { cursorChatsDir } from "@sma1lboy/rove-core/engine/adapters/cursor-local/history.ts"
import { bobDbPath } from "@sma1lboy/rove-core/engine/core/vendor-home.ts"
import { vi } from "vitest"

export const SAID = "fix the login"
export const SAID_AT = "2026-12-06T23:30:00.000Z"

export function linkedWorktree(): { home: string; real: string; link: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rove-linked-worktree-")))
  const [home, real, link] = [join(root, "home"), join(root, "real"), join(root, "link")]
  mkdirSync(home)
  mkdirSync(real)
  symlinkSync(real, link, "junction")
  vi.stubEnv("HOME", home)
  vi.stubEnv("USERPROFILE", home)
  for (const name of ["CODEX_HOME", "COPILOT_HOME", "KIMI_CODE_HOME"]) vi.stubEnv(name, undefined)
  return { home, real, link }
}

function put(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

const lines = (...records: unknown[]): string => `${records.map((r) => JSON.stringify(r)).join("\n")}\n`

export const recordConversation = {
  codex(home: string, cwd: string, id: string) {
    const content = [{ type: "input_text", text: SAID }]
    put(
      join(home, ".codex", "sessions", "2026", "12", "06", `rollout-2026-12-06T23-30-00-${id}.jsonl`),
      lines(
        { timestamp: SAID_AT, type: "session_meta", payload: { id, cwd, timestamp: SAID_AT } },
        { timestamp: SAID_AT, type: "response_item", payload: { type: "message", role: "user", content } },
      ),
    )
  },
  copilot(home: string, cwd: string, id: string) {
    const dir = join(home, ".copilot", "session-state", id)
    put(join(dir, "workspace.yaml"), `id: ${id}\ncwd: ${cwd}\nupdated_at: ${SAID_AT}\n`)
    put(join(dir, "events.jsonl"), "{}\n")
  },
  kimi(home: string, cwd: string, id: string) {
    const root = join(home, ".kimi-code")
    const sessionDir = join(root, "sessions", id)
    put(join(sessionDir, "agents", "main", "wire.jsonl"), "{}\n")
    put(join(root, "session_index.jsonl"), lines({ sessionId: id, sessionDir, workDir: cwd }))
  },
  antigravity(home: string, cwd: string, id: string) {
    const root = join(home, ".gemini", "antigravity-cli")
    const summary = { UpdatedAt: SAID_AT, WorkspaceURIs: [pathToFileURL(cwd).href] }
    put(join(root, "cache", "conversation_metadata.json"), JSON.stringify({ conversations: { [id]: { summary } } }))
    put(
      join(root, "brain", id, ".system_generated", "logs", "transcript.jsonl"),
      lines({ type: "USER_INPUT", created_at: SAID_AT, content: SAID }),
    )
  },
  cursor(home: string, cwd: string, id: string) {
    put(join(cursorChatsDir(cwd, home), id, "store.db"), "")
  },
  bob(home: string, cwd: string, id: string) {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
    mkdirSync(dirname(bobDbPath(home)), { recursive: true })
    const db = new DatabaseSync(bobDbPath(home))
    db.exec("CREATE TABLE tasks (id TEXT, env TEXT, costs TEXT, created_at INT, updated_at INT)")
    db.prepare("INSERT INTO tasks VALUES (?,?,?,?,?)").run(id, JSON.stringify({ workspace: cwd }), null, 100, 200)
    db.close()
  },
}
