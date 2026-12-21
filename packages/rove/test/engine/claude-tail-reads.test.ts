import { appendFile, mkdir, mkdtemp, readFile, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  appendInterruptedUserPrompt,
  encodeCwd,
  probeSessionContext,
  readSessionModel,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { expect, it } from "vitest"

const CWD = "/work/repo"
const assistant = (model: string, uuid: string) =>
  JSON.stringify({ type: "assistant", uuid, cwd: CWD, message: { role: "assistant", model, content: "hi" } })

async function bigSession(sid: string) {
  const root = await mkdtemp(path.join(tmpdir(), "rove-claude-tail-"))
  const dir = path.join(root, encodeCwd(CWD))
  await mkdir(dir)
  const file = path.join(dir, `${sid}.jsonl`)
  await writeFile(file, `${assistant("claude-old", "u-old")}\n`)
  await truncate(file, 300 * 1024 * 1024)
  await appendFile(file, `\n${assistant("claude-opus-5-5", "u-last")}\n`)
  const deps = {
    projectsDir: () => root,
    readdir: async () => [encodeCwd(CWD)],
    readFile: (p: string) => readFile(p, "utf8"),
    pathExists: async () => true,
  }
  return { file, deps }
}

it("reads the session model from the end of a transcript past the old 100 MB cap", async () => {
  const { deps } = await bigSession("model")
  expect(await readSessionModel("model", undefined, deps)).toBe("claude-opus-5-5")
  expect(await readSessionModel("model", CWD, deps)).toBe("claude-opus-5-5")
})

it("finds the cwd and model to probe with from the end of a large transcript", async () => {
  const { deps } = await bigSession("probe")
  const asked: string[] = []
  await probeSessionContext("probe", deps, async (sid, cwd, model) => {
    asked.push(`${sid}@${cwd}@${model}`)
    return ""
  })
  expect(asked).toEqual(["probe@/work/repo@claude-opus-5-5"])
})

it("threads a rescued prompt onto the last record of a large transcript", async () => {
  const { file, deps } = await bigSession("append")
  await appendInterruptedUserPrompt("append", CWD, "rescued", deps)
  const tail = (await readFile(file, "utf8")).trimEnd().split("\n").at(-1) ?? ""
  expect(JSON.parse(tail)).toMatchObject({ parentUuid: "u-last", message: { role: "user", content: "rescued" } })
})
