import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { realpathSync } from "node:fs"
import { resolve } from "node:path"
import { REPO, WEB } from "../scripts/paths.ts"
import { newRoot, sleep } from "./app.ts"

const PACKAGES = resolve(REPO, "packages")
const HARNESS = resolve(PACKAGES, "rove-harness/e2e")
const LONG_CHAT = "Yuzu"
const TOOL_CHAT = "Alfred"
export const PLAIN_CHAT = "Sudachi"

const reply = (i: number) =>
  `[M${i}] Reply ${i}\n\nThis paragraph exists to give the transcript real height and wrapping, with **bold**, \`inline code\`, and Chinese 中文混排.\n\n- point one\n- point two\n\n\`\`\`ts\nexport const item${i} = ${i}\n\`\`\``
const question = (i: number) => `[M${i}] Question ${i}: how should part ${i} of the plan work?`

function processesUnder(root: string): string[] {
  const { stdout } = spawnSync("ps", ["-Axww", "-o", "pid=,command="], { encoding: "utf8" })
  return stdout.split("\n").filter((line) => line.includes(`${root}/`) && !line.includes("ps -Axww"))
}

function addToolCalls(chat: any) {
  const line = (type: string, message: any) => {
    const entry = {
      type,
      uuid: `${chat.sessionId}-${chat.n++}`,
      sessionId: chat.sessionId,
      cwd: chat.cwd,
      timestamp: new Date().toISOString(),
      message,
    }
    appendFileSync(chat.file, `${JSON.stringify(entry)}\n`)
  }
  for (let i = 0; i < 10; i++) {
    const call = { type: "tool_use", id: `toolu_${i}`, name: "Read", input: { file_path: `/demo/step-${i}.txt` } }
    line("assistant", {
      role: "assistant",
      id: `msg_t${i}`,
      model: "claude-sonnet-5-5",
      usage: { input_tokens: 1, output_tokens: 1 },
      content: [call],
    })
    line("user", { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: `step ${i} done` }] })
  }
}

export async function startBackend(options: { messages?: number; bots?: number } = {}) {
  const { api, say, seedAway, stopHome } = await import(resolve(HARNESS, "away/fixture.ts"))
  const { startBridge, stopBridge } = await import(resolve(HARNESS, "tour/shoot.ts"))
  if (!existsSync(resolve(WEB, "dist/index.html"))) await Bun.$`bun run build`.cwd(WEB).quiet()
  const root = realpathSync(newRoot("back"))
  const { version } = await Bun.file(resolve(PACKAGES, "rove/package.json")).json()
  const { home, chats } = await seedAway(root, resolve(PACKAGES, "rove"), version)
  let bridge: any
  const stop = async () => {
    if (bridge) await stopBridge(bridge)
    stopHome(home)
    await sleep(500)
    const left = processesUnder(root)
    for (const line of left) process.kill(Number.parseInt(line), "SIGKILL")
    rmSync(root, { recursive: true, force: true })
    return left
  }
  try {
    for (let i = 0; i < (options.messages ?? 200); i++)
      await say(chats.get(LONG_CHAT), i % 2 ? "assistant" : "user", i % 2 ? reply(i) : question(i))
    addToolCalls(chats.get(TOOL_CHAT))
    await say(chats.get(TOOL_CHAT), "assistant", "Tool steps done.")
    const engine = resolve(import.meta.dir, "stand-in-claude.mjs")
    const other = resolve(HARNESS, "away/claude.mjs")
    writeFileSync(
      `${home.home}/stand-in/claude`,
      `#!/bin/sh\nAWAY_CLAUDE="${other}" exec "${process.execPath}" "${engine}" "$@"\n`,
    )
    stopHome(home)
    bridge = await startBridge(home)
    const { tasks } = api(home, ["list"]) as { tasks: any[] }
    for (const task of tasks.filter((task) => [LONG_CHAT, TOOL_CHAT].includes(task.title)))
      api(home, ["tab-revive", "--task-id", task.id, "--tab", "tab-1"])
    for (const name of [PLAIN_CHAT, "Mikan", "Kabosu", "Ponkan"].slice(0, options.bots ?? 1))
      api(home, ["bot-create", "--name", name, "--hello", `Hello ${name}`])
  } catch (error) {
    await stop()
    throw error
  }
  const transcripts = `${home.home}/.claude/projects`
  const lines = (bot: string): any[] =>
    readdirSync(transcripts)
      .filter((dir) => dir.endsWith(`-${bot.toLowerCase()}`))
      .flatMap((dir) => readdirSync(`${transcripts}/${dir}`).map((file) => `${transcripts}/${dir}/${file}`))
      .flatMap((file) => readFileSync(file, "utf8").split("\n").filter(Boolean))
      .map((line) => JSON.parse(line))
  const port = Number(new URL(bridge.url).port)
  return {
    root,
    url: bridge.url as string,
    sent: (bot: string): string[] =>
      lines(bot)
        .filter((line) => line.type === "user")
        .map(({ message }) =>
          typeof message.content === "string"
            ? message.content
            : message.content.map((part: any) => part.text ?? "").join(""),
        ),
    disconnect: () => stopBridge(bridge),
    reconnect: async () => {
      bridge = await startBridge(home, port)
    },
    stop,
  }
}
export type Backend = Awaited<ReturnType<typeof startBackend>>
