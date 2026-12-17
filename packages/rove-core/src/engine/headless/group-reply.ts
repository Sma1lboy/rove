import { writeFileSync } from "node:fs"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env"
import { textFrames } from "../../bots/group-stream.ts"
import { MAGPIE_ENGINE } from "../core/magpie.ts"
import { engineEntry } from "../core/registry.ts"
import type { HeadlessHost } from "./live.ts"

const ignore = () => {}

const JUDGE: Record<string, readonly string[]> = {
  claude: ["--judge", "--effort", "low"],
  [MAGPIE_ENGINE]: ["--judge"],
  codex: ["--group", "-c", 'model_reasoning_effort="low"'],
}
const REPLY: Record<string, readonly string[]> = { claude: ["--group"], [MAGPIE_ENGINE]: ["--group"] }
const GROUP = ["--group"]
const FRAME_MS = 120

export const groupEngineArgs = (engine: string, model: string | undefined, mode: string | undefined): string[] => [
  ...((mode === "judge" ? JUDGE : REPLY)[engine] ?? GROUP),
  ...(model ? ["--model", model] : []),
]

export async function runGroupReply([engine = "", model, mode]: string[]): Promise<void> {
  setRoveEnv("HEADLESS", "1")
  const headless = engineEntry(engine).headless
  if (!headless) throw new Error("No headless engine")
  const prompt = await Bun.stdin.text()
  let reply = ""
  let shown = ""
  let sent = 0
  const frames = textFrames((frame) => writeFileSync(2, frame))
  const result = Promise.withResolvers<string>()
  const host: HeadlessHost = {
    cwd: process.cwd(),
    say: ignore,
    note: ignore,
    stream: (delta) => {
      if (mode === "judge") return
      shown += delta
      if (!shown.trim() || Date.now() - sent < FRAME_MS) return
      sent = Date.now()
      frames.show(shown)
    },
    settle: (text) => {
      shown = ""
      frames.restart()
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
  const session = await run(groupEngineArgs(engine, model, mode), host)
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
