import { writeFileSync } from "node:fs"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env"
import { GROUP_TYPING_MARK } from "../../bots/group.ts"
import { engineEntry } from "../registry.ts"
import type { HeadlessHost } from "./live.ts"

const ignore = () => {}

const JUDGE: Record<string, readonly string[]> = {
  claude: ["--judge", "--effort", "low"],
  codex: ["-c", 'model_reasoning_effort="low"'],
}

export async function runGroupReply([engine = "", model, mode]: string[]): Promise<void> {
  setRoveEnv("HEADLESS", "1")
  const headless = engineEntry(engine).headless
  if (!headless) throw new Error("No headless engine")
  const prompt = await Bun.stdin.text()
  let reply = ""
  let typed = mode === "judge"
  const result = Promise.withResolvers<string>()
  const host: HeadlessHost = {
    cwd: process.cwd(),
    say: ignore,
    note: ignore,
    stream: (delta) => {
      if (typed || !delta.trim()) return
      typed = true
      writeFileSync(2, GROUP_TYPING_MARK)
    },
    settle: (text) => {
      if (text.trim()) reply = text.trim()
    },
    tool: ignore,
    output: ignore,
    compacting: ignore,
    compacted: ignore,
    update: ignore,
    turnStart: ignore,
    turnEnd: (error) => (error || !reply ? result.reject(new Error(error || "Empty reply")) : result.resolve(reply)),
    ask: async () => "deny",
    keep: ignore,
    session: ignore,
  }
  const run = await headless.load()
  const effort = mode === "judge" ? (JUDGE[engine] ?? []) : []
  const session = await run([...(model ? ["--model", model] : []), ...effort], host)
  process.once("SIGTERM", () => {
    session.close()
    process.exit(1)
  })
  try {
    session.send(prompt)
    const text = await Promise.race([
      result.promise,
      session.done.then(() => {
        throw new Error("Engine exited")
      }),
    ])
    writeFileSync(1, text)
  } finally {
    session.close()
  }
  process.exit(0)
}
