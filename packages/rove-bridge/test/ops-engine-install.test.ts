import { expect, test } from "bun:test"
import { createEngineInstallOps } from "../src/ops/settings/engine-install.ts"
import { installerEnv, runInstaller } from "../src/ops/settings/install-job.ts"
import type { OpContext } from "../src/ops/types.ts"

function setup(over: { found?: boolean; npm?: boolean; works?: boolean; shell?: boolean } = {}) {
  let found = over.found === true
  const ran: string[] = []
  const setUps: boolean[] = []
  const gate = Promise.withResolvers<void>()
  const ops = createEngineInstallOps({
    found: async () => found,
    hasShell: () => over.shell !== false,
    hasNpm: async () => over.npm === true,
    setUp: async () => void setUps.push(found),
    run: async (command, onLine) => {
      ran.push(command)
      onLine("Downloading")
      await gate.promise
      onLine("curl: (6) Could not resolve host")
      found = over.works !== false
    },
  })
  const lines: string[] = []
  const press = (id: string) =>
    ops["engine.install"]!.run({ id }, { progress: (line: string) => lines.push(line) } as unknown as OpContext)
  return { press, ran, setUps, lines, finish: () => gate.resolve() }
}

test("two presses run the vendor's installer once and both hear it is done", async () => {
  const { press, ran, setUps, lines, finish } = setup()
  const both = Promise.all([press("claude"), press("claude")])
  finish()
  expect(await both).toEqual([{ installed: true }, { installed: true }])
  expect(ran).toHaveLength(1)
  expect(setUps).toEqual([true])
  expect(ran[0]).toContain("claude.ai/install")
  expect(lines).toContain("Downloading")
})

test("an engine that is already there is not installed again", async () => {
  const { press, ran } = setup({ found: true })
  await press("claude")
  expect(ran).toEqual([])
})

test("an installer that leaves no program behind is a failure, with what it said and the command to run by hand", async () => {
  const { press, finish } = setup({ works: false })
  const pressed = press("codex")
  finish()
  await expect(pressed).rejects.toMatchObject({
    code: "INSTALL_FAILED",
    message: expect.stringContaining("Could not resolve host"),
    detail: { command: expect.stringContaining("codex") },
  })
})

test("an engine that only comes through npm names Node.js instead of running a command that cannot work", async () => {
  const without = setup()
  await expect(without.press("bob")).rejects.toMatchObject({ code: "NEEDS_NODE" })
  expect(without.ran).toEqual([])
  const beside = setup({ npm: true })
  const pressed = beside.press("bob")
  beside.finish()
  await pressed
  expect(beside.ran).toEqual(["npm install -g @ibm/bob"])
})

test("on a Windows computer without Git an agent's installer is not started; the page hears that Git comes first", async () => {
  const { press, ran } = setup({ shell: false })
  await expect(press("claude")).rejects.toMatchObject({ code: "NEEDS_GIT" })
  expect(ran).toEqual([])
})

test.skipIf(process.platform === "win32")("an installer has no terminal to wait at", async () => {
  const lines: string[] = []
  await runInstaller(
    "if (: </dev/tty) 2>/dev/null; then echo asks; else echo quiet; fi; printf '\\033[31mred\\033[0m\\r'",
    (l) => lines.push(l),
  )
  expect(lines.slice(-2)).toEqual(["quiet", "red"])
})

test("an installer does not get PowerShell 7's modules, which Windows PowerShell cannot load", () => {
  expect(installerEnv({ PSModulePath: "C:\\Program Files\\PowerShell\\7\\Modules", PATH: "C:\\bin" })).toEqual({
    PATH: "C:\\bin",
  })
})
