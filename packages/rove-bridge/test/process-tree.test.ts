import { expect, test } from "bun:test"
import { signal, treeOf } from "@sma1lboy/rove-core/engine/session/process-tree.ts"

const DETACHES = `
  const child = require("node:child_process").spawn("sleep", ["300"], { detached: true, stdio: "ignore" })
  console.log(child.pid)
  setInterval(() => {}, 1000)
`

test("finds and stops a command that left its engine's process group", async () => {
  const engine = Bun.spawn([process.execPath, "-e", DETACHES], { stdout: "pipe" })
  const { value } = await engine.stdout.getReader().read()
  const command = Number(new TextDecoder().decode(value))
  const [root, ...started] = await treeOf(engine.pid)
  expect(root).toBe(engine.pid)
  expect(started).toContain(command)
  signal([engine.pid, ...started], "SIGKILL")
  await engine.exited
  const state = () =>
    Bun.spawnSync(["ps", "-o", "stat=", "-p", String(command)])
      .stdout.toString()
      .trim()
  for (const until = Date.now() + 4_000; state() && !state().startsWith("Z") && Date.now() < until; )
    await Bun.sleep(20)
  expect(state().replace(/^Z.*/, "")).toBe("")
})
