import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { type MachineConfig, addMachine, getMachine, removeMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  createSandboxMachine,
  disposeSandboxMachine,
  forgetSandboxKey,
  parseSandboxExecArgs,
  sandboxApiKey,
  sandboxKeptUntil,
  sandboxStatus,
  saveSandboxKey,
  setSandboxGithub,
  setSandboxSize,
  stopSandbox,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { daytonaDriver } from "@sma1lboy/rove-core/machines/sandboxes/daytona.ts"
import { machineSshArgs } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { machineSandbox } from "../../src/cli/machine/machine-sandbox.ts"

const requests = vi.hoisted(() => [] as { url: string; method: string; body?: unknown }[])
const api = vi.hoisted(() => ({
  state: "started",
  mode: "ok" as "ok" | "unauthorized" | "broken" | "quota" | "killFails",
  keepsMinutes: 1440 as number | undefined,
  boxes: [] as { id: string; state?: string; desiredState?: string; cpu?: number }[],
}))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

beforeEach(() => {
  requests.length = 0
  api.mode = "ok"
  api.state = "started"
  api.keepsMinutes = 1440
  api.boxes = []
  process.env.DAYTONA_API_KEY = ""
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ url, method, ...(body !== undefined ? { body } : {}) })
    if (api.mode === "broken") throw new TypeError("Unable to connect")
    if (api.mode === "unauthorized") return json({ message: "Invalid credentials" }, 401)
    if (api.mode === "quota") {
      return json({ message: "Total memory limit exceeded. Maximum allowed: 10GiB." }, 400)
    }
    if (method === "GET" && url.startsWith("https://app.daytona.io/api/sandbox?")) return json({ items: api.boxes })
    if (method === "GET" && url.includes("/sandbox/sb-"))
      return json({
        id: "sb-1",
        state: api.state,
        cpu: 2,
        autoDeleteInterval: api.keepsMinutes,
        updatedAt: "2026-12-27T09:00:00.000Z",
      })
    if (method === "DELETE") {
      if (api.mode === "killFails") return json({ message: "internal error" }, 500)
      return json({ id: "sb-1" })
    }
    if (method === "POST" && url === "https://app.daytona.io/api/sandbox") {
      return json({ id: "sb-1", state: "started", cpu: 2, memory: 4, disk: 8 })
    }
    if (url.includes("/autodelete/")) {
      if (api.keepsMinutes === 0) return json({ message: "Ephemeral sandboxes cannot be made persistent" }, 400)
      api.keepsMinutes = Number(url.split("/").at(-1))
    }
    if (method === "POST" && url.endsWith("/start")) api.state = "started"
    if (url.endsWith("/process/execute")) return json({ exitCode: 0, result: "" })
    return json({})
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  removeMachine("daytona-good")
  removeMachine("daytona-gone")
  removeMachine("daytona-kill")
  removeMachine("daytona-odd")
})

describe("connecting Daytona", () => {
  test("a rejected key is not saved or echoed; a good key is saved readable only by this user", async () => {
    api.mode = "unauthorized"
    const rejected = await saveSandboxKey("daytona", "wrong-key").catch((err: Error) => err)
    expect(rejected?.message).toMatch(/Daytona did not accept this key/)
    expect(rejected?.message).not.toContain("wrong-key")
    expect(sandboxApiKey("daytona")).toBeUndefined()
    api.mode = "ok"
    await saveSandboxKey("daytona", " good-key ")
    const file = join(roveStateDir(), "daytona.json")
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(file, "utf8")).apiKey).toBe("good-key")
    expect(sandboxApiKey("daytona")).toBe("good-key")
    expect(sandboxStatus("daytona")).toEqual({ key: "saved", github: null, size: "medium" })
  })

  test("an unreachable Daytona says so instead of pretending the key is wrong", async () => {
    api.mode = "broken"
    const rejected = await saveSandboxKey("daytona", "good-key").catch((err: Error) => err)
    expect(rejected?.message).toMatch(/Could not reach Daytona/)
    expect(rejected?.message).toMatch(/internet connection/)
  })

  test("disconnecting refuses while a Daytona sandbox is open, and keeps the size and GitHub choice", async () => {
    api.mode = "ok"
    await saveSandboxKey("daytona", "good-key")
    setSandboxGithub("daytona", true)
    setSandboxSize("small")
    const box: MachineConfig = { host: "sb-1", auth: { kind: "key" }, sandbox: { provider: "daytona", id: "sb-1" } }
    addMachine("daytona-good", box)
    expect(() => forgetSandboxKey("daytona")).toThrow(/still open/)
    removeMachine("daytona-good")
    forgetSandboxKey("daytona")
    expect(sandboxApiKey("daytona")).toBeUndefined()
    expect(sandboxStatus("daytona")).toMatchObject({ key: null, github: true, size: "small" })
  })
})

describe("a Daytona sandbox as a machine", () => {
  test("its driver lists only sandboxes that still exist, ignoring DESTROYED_ and destroying", async () => {
    api.boxes = [
      { id: "live", state: "started" },
      { id: "stopped", state: "stopped" },
      { id: "DESTROYED_abc", state: "destroying" },
      { id: "dying", state: "destroying" },
      { id: "desired", state: "stopped", desiredState: "destroyed" },
    ]
    const ids = await daytonaDriver.running("good-key")
    expect([...ids].sort()).toEqual(["live", "stopped"])
  })

  test("opening defaults to the medium snapshot with auto-stop, and honors small and the GitHub token", async () => {
    const medium = await daytonaDriver.create("good-key", {})
    expect(requests.at(-1)?.body).toMatchObject({
      snapshot: "daytona-medium",
      labels: { createdBy: "rove" },
      autoStopInterval: 60,
      autoDeleteInterval: 1440,
    })
    await medium.close()
    requests.length = 0
    const small = await daytonaDriver.create("good-key", { size: "small", githubToken: "gh-token" })
    expect(requests[0]?.body).toMatchObject({
      snapshot: "daytona-small",
      env: { GH_TOKEN: "gh-token" },
    })
    await small.close()
  })

  test("a quota-full Daytona says there is no room instead of hanging", async () => {
    await saveSandboxKey("daytona", "good-key")
    api.mode = "quota"
    const refused = await createSandboxMachine({ provider: "daytona" }).catch((err: Error) => err)
    const why = refused instanceof Error ? refused.message : ""
    expect(why).toMatch(/no room for another sandbox/)
    expect(why).toMatch(/Total memory limit exceeded/)
  })

  test("a stopped sandbox stays stopped for an automatic reconnect, and starts for a command someone runs", async () => {
    const started = () => requests.filter((r) => r.method === "POST" && r.url.endsWith("/sandbox/sb-1/start")).length
    api.state = "stopped"
    await expect(daytonaDriver.connect("good-key", "sb-1", { wake: false })).rejects.toThrow(/files are kept for a day/)
    expect(started()).toBe(0)
    await daytonaDriver.connect("good-key", "sb-1")
    expect(started()).toBe(1)
  })

  test("the connection Rove holds open asks not to wake it; a command does not", () => {
    const box: MachineConfig = { host: "sb-1", auth: { kind: "key" }, sandbox: { provider: "daytona", id: "sb-1" } }
    const flags = (argv: string[]) => parseSandboxExecArgs([...argv.slice(1), "ls"])
    expect(flags(machineSshArgs("daytona-good", box, { wake: false }))).toMatchObject({ id: "sb-1", wake: false })
    expect(flags(machineSshArgs("daytona-good", box))).toEqual({ tty: false, id: "sb-1", command: "ls" })
  })

  test("a stopped sandbox tells until when its files are kept; a running one does not", async () => {
    await saveSandboxKey("daytona", "good-key")
    addMachine("daytona-good", { host: "sb-1", auth: { kind: "key" }, sandbox: { provider: "daytona", id: "sb-1" } })
    expect(await sandboxKeptUntil("daytona-good")).toBeNull()
    api.state = "stopped"
    expect(await sandboxKeptUntil("daytona-good")).toBe("2026-12-28T09:00:00.000Z")
  })

  test("Rove never stops a sandbox whose files would go with it", async () => {
    const stops = () => requests.filter((r) => r.url.endsWith("/sandbox/sb-1/stop")).length
    await saveSandboxKey("daytona", "good-key")
    addMachine("daytona-good", {
      host: "sb-1",
      auth: { kind: "key" },
      sandbox: { provider: "daytona", id: "sb-1" },
    })
    api.keepsMinutes = 0
    await expect(stopSandbox("daytona-good")).rejects.toThrow(/cannot be made persistent/)
    expect(stops()).toBe(0)
    api.keepsMinutes = 30
    await stopSandbox("daytona-good")
    expect(api.keepsMinutes).toBe(1440)
    expect(stops()).toBe(1)
  })

  test("closing kills through Daytona and forgets the machine; a refused kill keeps it marked", async () => {
    const box: MachineConfig = { host: "sb-1", auth: { kind: "key" }, sandbox: { provider: "daytona", id: "sb-1" } }
    await saveSandboxKey("daytona", "good-key")
    addMachine("daytona-good", box)
    await disposeSandboxMachine("daytona-good")
    expect(getMachine("daytona-good")).toBeNull()
    expect(requests.some((r) => r.method === "DELETE" && r.url.endsWith("/sandbox/sb-1"))).toBe(true)

    api.mode = "killFails"
    addMachine("daytona-kill", box)
    await expect(disposeSandboxMachine("daytona-kill")).rejects.toThrow(/refused to close/)
    expect(getMachine("daytona-kill")?.sandbox?.closeFailed).toMatch(/500/)
  })

  test("an unknown provider recorded by a newer Rove does not crash this one", async () => {
    const odd = {
      host: "sb-1",
      auth: { kind: "key" },
      sandbox: { provider: "mystery", id: "sb-1" },
    } as unknown as MachineConfig
    addMachine("daytona-odd", odd)
    await expect(disposeSandboxMachine("daytona-odd")).rejects.toThrow(/unknown sandbox provider/)
    expect(getMachine("daytona-odd")?.sandbox?.closeFailed).toMatch(/unknown sandbox provider/)
  })
})

describe("Daytona install setup", () => {
  test("installs Rove from npm, and configures git credentials only with the GitHub token opt-in", () => {
    expect(daytonaDriver.setupCommand({})).toBe("npm install -g @sma1lboy/rove@next")
    const withToken = daytonaDriver.setupCommand({ githubToken: "gh-token" })
    expect(withToken).toContain("npm install -g @sma1lboy/rove@next")
    expect(withToken).toContain("credential.https://github.com.helper")
    expect(withToken).toContain("$GH_TOKEN")
  })
})

describe("sandbox-exec provider flag", () => {
  test("old shims without --provider still mean E2B, and new ones name their provider", () => {
    expect(parseSandboxExecArgs(["sb-1", "ls"])).toEqual({ tty: false, id: "sb-1", command: "ls" })
    expect(parseSandboxExecArgs(["--provider", "daytona", "sb-1", "ls"])).toEqual({
      tty: false,
      id: "sb-1",
      command: "ls",
      provider: "daytona",
    })
    expect(parseSandboxExecArgs(["--provider=mystery", "sb-1", "ls"])).toBeTypeOf("string")
  })
})

describe("rove machine sandbox arguments", () => {
  const refuse = (message: string): never => {
    throw new Error(message)
  }

  test.each([
    ["close", "daytona-good", "daytona-kill"],
    ["login", "daytona", "key-on-the-command-line"],
    ["github", "allow", "daytona"],
  ])("sandbox %s refuses an argument it would otherwise ignore", async (...argv) => {
    await expect(machineSandbox(argv, refuse, refuse)).rejects.toThrow(/unexpected argument/)
    expect(requests).toEqual([])
  })
})
