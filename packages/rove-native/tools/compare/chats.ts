export const MODEL = "claude-sonnet-5-6"

type Block = Record<string, unknown>
export interface Line {
  readonly at: number
  readonly role: "user" | "assistant"
  readonly content: string | Block[]
}
export interface Chat {
  readonly title: string
  readonly repo: "api" | "web" | "docs"
  readonly parent?: string
  readonly engine?: "claude" | "codex" | "shell"
  readonly pinned?: boolean
  readonly state?: string
  readonly detail?: Record<string, unknown>
  readonly endedAgo?: number
  readonly lines?: readonly Line[]
}

const say = (text: string): Block => ({ type: "text", text })
const think = (thinking: string): Block => ({ type: "thinking", thinking })

function script(
  ...turns: (
    | string
    | Block[]
    | readonly [name: string, input: Record<string, unknown>, output: string | null, failed?: boolean]
  )[]
): Line[] {
  const lines: Line[] = []
  let at = 0
  let calls = 0
  for (const turn of turns) {
    at += 7
    if (typeof turn === "string") lines.push({ at, role: "user", content: turn })
    else if (typeof turn[0] === "string") {
      const [name, input, output, failed] = turn as readonly [string, Record<string, unknown>, string | null, boolean?]
      const id = `call_${calls++}`
      lines.push({ at, role: "assistant", content: [{ type: "tool_use", id, name, input }] })
      if (output === null) continue
      at += 2
      lines.push({
        at,
        role: "user",
        content: [{ type: "tool_result", tool_use_id: id, content: output, is_error: failed ?? false }],
      })
    } else lines.push({ at, role: "assistant", content: turn as Block[] })
  }
  return lines
}

const MARKDOWN = `## Retry design

Failed webhooks go back on a queue and are tried again with **exponential backoff**. The client never sees it; see the [delivery notes](https://example.com/notes) for the *old* behaviour.

1. Take the oldest due row with \`FOR UPDATE SKIP LOCKED\`.
2. Post it with a 5 s timeout.
3. On failure, set \`next_at\` and release the row.

- A 4xx is final, except 429
- A 5xx or a timeout is retried
  - five attempts at most
  - then it lands in the dead-letter table

> Two workers can never post the same event, because the row lock is held until the write.

| Attempt | Wait | Total |
|---|---:|---:|
| 1 | 30 s | 30 s |
| 2 | 2 min | 2 min 30 s |
| 3 | 8 min | 10 min 30 s |

### The loop

\`\`\`ts
export async function deliver(row: Webhook): Promise<void> {
  const wait = BASE_MS * 4 ** row.attempts // 30 s, 2 min, 8 min
  const res = await fetch(row.url, { method: "POST", body: row.body })
  if (!res.ok && row.attempts < 5) await retryLater(row.id, wait)
}
\`\`\`

---

- [x] Schema and worker
- [ ] Dead-letter page`

const CHINESE = `登录页现在分三档：

1. **宽屏**：左边插图，右边表单，表单最宽 \`420px\`
2. **平板**：插图收到顶部，高度减半
3. **手机**：只留表单，按钮贴底

改动都在 \`src/login.css\` 里，没有动结构。中英文混排时（例如 “Sign in with GitHub”）按钮会自动换行，不会撑破容器。

> 在 375px 宽的屏幕上试过，横竖屏都正常。

\`\`\`css
.login { display: grid; grid-template-columns: 1fr minmax(320px, 420px); }
@media (max-width: 720px) { .login { grid-template-columns: 1fr; } }
\`\`\``

const TOOLS = script(
  "GET /audit returns every row. Page it: 50 a page, cursor on the id.",
  [think("Find where rows are read, then page there."), say("I'll find where the rows are read.")],
  [
    "Grep",
    { pattern: "listAudit", path: "src" },
    "src/audit.ts:1:export function listAudit() {\nsrc/routes.ts:14:  return listAudit()",
  ],
  ["Glob", { pattern: "src/**/*.test.ts" }, "src/audit.test.ts"],
  ["Read", { file_path: "src/audit.ts" }, "     1\texport function listAudit() {\n     2\t  return rows\n     3\t}\n"],
  [
    "Edit",
    {
      file_path: "src/audit.ts",
      old_string: "export function listAudit() {\n  return rows\n}",
      new_string:
        "export function listAudit(after = 0, limit = 50) {\n  return rows.filter((row) => row.id > after).slice(0, limit)\n}",
    },
    "The file src/audit.ts has been updated.",
  ],
  [
    "Bash",
    { command: "bun test src/audit.test.ts", description: "Run the audit tests" },
    "1 fail\n  expected 50 rows, got 0: `rows` is not defined",
    true,
  ],
  [say("`rows` was never imported in this file. Checking where it lives.")],
  [
    "Bash",
    { command: "grep -rn 'export const rows' src", description: "Find the rows export" },
    "src/db.ts:3:export const rows: AuditRow[] = []",
  ],
  [
    "Write",
    {
      file_path: "src/cursor.ts",
      content:
        "export const encode = (id: number) => id.toString(36)\nexport const decode = (text: string) => Number.parseInt(text, 36)\n",
    },
    "File created successfully at: src/cursor.ts",
  ],
  [
    "WebFetch",
    { url: "https://example.com/cursor-paging", prompt: "How do cursors handle deletes?" },
    "Cursors keep their place when rows are deleted.",
  ],
  [
    "TodoWrite",
    {
      todos: [
        { content: "Page the query", status: "completed", activeForm: "Paging the query" },
        { content: "Return the next cursor", status: "in_progress", activeForm: "Returning the next cursor" },
      ],
    },
    "Todos have been modified successfully.",
  ],
  [
    "Task",
    {
      description: "Check the API docs",
      prompt: "Look for places that describe GET /audit.",
      subagent_type: "Explore",
    },
    "docs/api.md describes it at line 40.",
  ],
  [
    "Bash",
    { command: "bun test", description: "Run every test" },
    Array.from({ length: 24 }, (_, i) => `✓ audit page ${i + 1} (${i + 2}ms)`).join("\n"),
  ],
  [say("`GET /audit` now returns 50 rows and a `next` cursor. All 24 tests pass.")],
)

const LONG = script(
  ...Array.from({ length: 60 }, (_, i) => [
    `Question ${i + 1}: what does step ${i + 1} of the migration change?`,
    [
      say(
        `Step ${i + 1} moves one table.\n\n- It copies \`table_${i + 1}\` in batches of 500\n- Reads stay on the old table until the copy is checked`,
      ),
    ],
  ]).flat(),
)

export const CHATS: readonly Chat[] = [
  {
    title: "Walk through the retry design",
    repo: "api",
    pinned: true,
    state: "turn-complete",
    endedAgo: 900,
    lines: script("How do webhook retries work now? Show me the loop.", [say(MARKDOWN)]),
  },
  { title: "Page the audit log", repo: "api", state: "turn-complete", endedAgo: 200, lines: TOOLS },
  {
    title: "Move the write path",
    repo: "api",
    parent: "Page the audit log",
    state: "turn-start",
    endedAgo: 4,
    lines: script(
      "Move the audit write path to the queue.",
      [say("Reading the write path first.")],
      ["Bash", { command: "sleep 600 && bun run migrate", description: "Run the migration" }, null],
    ),
  },
  {
    title: "Check the indexes",
    repo: "api",
    parent: "Move the write path",
    state: "turn-complete",
    endedAgo: 90,
    lines: script("Which indexes does paging need?", [say("One, on `(id)`. It already exists.")]),
  },
  {
    title: "Choose a session store",
    repo: "api",
    state: "awaiting-input",
    endedAgo: 30,
    lines: script(
      "Sessions live in process memory, so a deploy logs everyone out. Move them to a store.",
      ["Grep", { pattern: "sessions", path: "src" }, "src/math.ts: no matches"],
      [
        say(
          "Nothing here talks to Redis or Postgres yet, so either one is a new dependency. Which store should sessions go in?",
        ),
      ],
    ),
  },
  {
    title: "Bump the lockfile",
    repo: "web",
    state: "turn-failed",
    endedAgo: 40,
    lines: script("Bump every dependency to its latest minor and make sure the build still passes.", [
      "Bash",
      { command: "npm install vite@5.4.8", description: "Bump vite" },
      "npm error code ENOTFOUND\nnpm error network request to https://registry.npmjs.org/vite failed",
      true,
    ]),
  },
  {
    title: "把登录页改成响应式布局",
    repo: "web",
    state: "turn-complete",
    endedAgo: 400,
    lines: script(
      "把登录页改成响应式的，手机上只留表单。改完告诉我动了哪些文件。",
      [say(CHINESE)],
      "很好。标题在 iPhone SE 上会不会换行？",
      [say("不会。标题用了 `clamp(20px, 5vw, 28px)`，最窄时也只占一行。")],
    ),
  },
  {
    title: "Migrate every table, one step at a time, without downtime for anyone",
    repo: "web",
    state: "turn-complete",
    endedAgo: 4000,
    lines: LONG,
  },
  {
    title: "Wait out the rate limit",
    repo: "web",
    state: "turn-failed",
    detail: { failure: "rate_limit" },
    endedAgo: 50,
    lines: script("Summarize the open issues.", [say("Reading them now.")]),
  },
  { title: "Dark mode for settings page", repo: "web", engine: "shell" },
  { title: "Compare two builds", repo: "web", engine: "shell" },
  { title: "Watch the logs", repo: "web", engine: "shell" },
  { title: "Port the CLI to Codex", repo: "web", engine: "codex" },
  { title: "新会话还没有内容", repo: "docs" },
  {
    title: "翻译退款说明",
    repo: "docs",
    state: "turn-start",
    endedAgo: 3,
    lines: script("把退款说明翻成英文。", [think("先读原文。"), say("正在读原文。")]),
  },
]
