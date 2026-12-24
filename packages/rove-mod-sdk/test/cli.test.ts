import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { rove } from "../src/cli.js"

const platform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-sdk-cli-"))
})
afterEach(() => {
  Object.defineProperty(process, "platform", platform)
  rmSync(dir, { recursive: true, force: true })
})

test("on Windows, a Rove that is a script file is started with the mod's own runtime", async () => {
  const binPath = join(dir, "rove.js")
  writeFileSync(binPath, "console.log(JSON.stringify(process.argv.slice(2)))")
  Object.defineProperty(process, "platform", { ...platform, value: "win32" })
  const res = await rove(["api", "notify", "--title", 'a "b" & c'], { binPath })
  expect(res).toMatchObject({ code: 0 })
  expect(JSON.parse(res.stdout)).toEqual(["api", "notify", "--title", 'a "b" & c'])
})

test("a missing Rove is still an error", async () => {
  await expect(rove(["api"], { binPath: join(dir, "rove") })).rejects.toThrow("ENOENT")
})
