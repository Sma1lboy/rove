import type { RawMessage } from "../../src/transcript/transcript-data.ts"

const T0 = Date.parse("2026-12-22T06:51:09.000Z")
export const at = (sec: number): number => T0 + sec * 1000
const iso = (sec: number) => new Date(at(sec)).toISOString()

type Step = readonly [start: number, end: number, name: string, input: unknown, output?: string]

const said = (sec: number, role: string, text: string): RawMessage => ({
  role,
  timestamp: iso(sec),
  blocks: [{ type: "text", text }],
})

function steps(rows: readonly Step[]): RawMessage[] {
  return rows.flatMap(([start, end, name, input, output = "ok"], i) => [
    {
      role: "assistant",
      timestamp: iso(start),
      blocks: [{ type: "tool_call", callId: `c${start}-${i}`, name, input }],
    },
    { role: "user", timestamp: iso(end), blocks: [{ type: "tool_result", callId: `c${start}-${i}`, output }] },
  ])
}

export const until = (messages: readonly RawMessage[], sec: number): RawMessage[] =>
  messages.filter((message) => Date.parse(message.timestamp ?? "") <= at(sec))

export const CODEX_TURN: readonly RawMessage[] = [
  said(0, "user", "Put the earlier lessons together into one book I can read top to bottom."),
  said(9, "assistant", "I'll gather the notes into one interactive book, then check it on a phone and a computer."),
  ...steps([
    [
      12,
      12.2,
      "exec",
      "text((await tools.exec_command({cmd:`pwd; cat SOUL.md MEMORY.md; rg -n 'course|notes' ~/notes/MEMORY.md | head -12\ncd /work/course; ls -la; for f in AGENTS.md web/AGENTS.md; do if test -f \"$f\"; then cat \"$f\"; fi; done\nsed -n '1,240p' web/lessons/00*.md\n`,max_output_tokens:6280})).output)",
    ],
    [
      24,
      25,
      "exec",
      "text((await tools.exec_command({cmd:`cd /work/course; sed -n '241,405p' web/lessons/00*.md; cat web/lessons/D1-01*.md; .venv/bin/python - <<'PY'\nfrom importlib.util import find_spec\nPY\nlsof -nP -iTCP:8770 -sTCP:LISTEN`,max_output_tokens:4400})).output)",
    ],
    [
      41,
      42,
      "exec",
      'const r=await tools.web__run({open:[{ref_id:"https://docs.pytorch.org/tutorials/a.html"},{ref_id:"https://arxiv.org/abs/1604.06174"}],response_length:"short"});text(r.content || r)',
    ],
    [
      168,
      169,
      "exec",
      "text(await tools.exec_command({cmd:`cd /work/course; ls -la web/gradient; head -2 /opt/homebrew/bin/jupyter-nbconvert; df -h .`}))",
    ],
    [240, 241, "exec", "await eval(load('cmdR'))(String.raw`cat >> content.py <<'PY'\nCHAPTERS = []\nPY`)"],
  ]),
]

export const CLAUDE_TURN: readonly RawMessage[] = [
  said(0, "user", "Fix the retry bug."),
  ...steps([
    [3, 4, "TaskCreate", { subject: "Find it" }, "Task #1 created successfully: Find it"],
    [4, 5, "TaskCreate", { subject: "Fix it" }, "Task #2 created successfully: Fix it"],
    [6, 7, "Read", { file_path: "/work/app/src/retry.ts" }],
    [8, 9, "TaskUpdate", { taskId: "1", status: "completed" }, "Updated task #1 status"],
    [12, 13, "Edit", { file_path: "/work/app/src/retry.ts", old_string: "a", new_string: "b" }],
    [20, 60, "Bash", { command: "cd /work/app && bun test test/retry.test.ts", description: "Run the retry tests" }],
  ]),
]
