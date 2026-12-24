import { expect, test } from "bun:test"
import { hostname } from "node:os"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import type { DiscoverFailure, DiscoverResult } from "@sma1lboy/rove-core/machines/discover.ts"
import { addMachine, getMachine, removeMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { type ConnectDeps, connectMachine } from "../src/ops/machines/connect.ts"
import { MachineStore, createMachineOps } from "../src/ops/machines/machines.ts"
import { ownHome } from "./own-home.ts"

ownHome()

const KEY = "256 SHA256:shown studio (ED25519)"
const OK: DiscoverResult = {
  ok: true,
  status: {
    socketPath: "/s",
    ptySocketPath: "/p",
    homeDir: "/home/me",
    hostname: "studio.local",
    roveVersion: "0.9.300",
    daemonPid: 7,
    relayPreamble: true,
  },
}
const NO_ROVE: DiscoverFailure = { ok: false, code: "NO_ROVE", message: "Rove is not installed" }

function setup(
  answers: (DiscoverResult | DiscoverFailure)[],
  keys: string[] | null = null,
  rpc: () => Promise<unknown> = async () => ({ daemonPid: 1 }),
) {
  const did: string[] = []
  const deps: ConnectDeps = {
    checkHostKey: async () => {
      did.push("host-key")
      return keys
        ? { state: "unknown", fingerprints: keys, destination: {} as never, trust: () => void did.push("trust") }
        : { state: "known" }
    },
    discover: async (_alias, config) => {
      did.push(config.strictHostKey ? "discover" : "discover-unpinned")
      return answers.length > 1 ? (answers.shift() as DiscoverResult) : (answers[0] as DiscoverResult)
    },
    run: async (_alias, _config, command) => {
      did.push(command)
      await Bun.sleep(5)
      return { stdout: "", stderr: "curl: could not resolve", exitCode: 0 }
    },
    exec: async (bin) => {
      did.push(bin)
      return { ok: false, stdout: "", stderr: "" }
    },
  }
  const ops = createMachineOps(new MachineStore(), { connect: (request) => connectMachine(request, deps), waitMs: 0 })
  const call = (op: string, args: Record<string, unknown>) =>
    ops[op]?.run(args, { api: { rpc } } as never) as Promise<unknown>
  return { did, call }
}

test("an address ssh would read as an option never reaches ssh", async () => {
  const { did, call } = setup([OK])
  for (const target of [
    "-oProxyCommand=touch /tmp/x",
    "-oProxyCommand=x",
    "me@-oProxyCommand=x",
    "a b",
    "a\u0000b",
    "$(x)",
  ])
    expect(await call("machines.add", { target })).toMatchObject({ step: "failed", reason: "bad-address" })
  expect(did).toEqual([])
})

test("an unknown host key is shown first, and only the one that was shown is trusted", async () => {
  const { did, call } = setup([OK], [KEY])
  expect(await call("machines.add", { target: "me@studio" })).toEqual({
    step: "host-key",
    target: "me@studio",
    fingerprints: [KEY],
  })
  expect(
    await call("machines.add", { target: "me@studio", trust: ["256 SHA256:other studio (ED25519)"] }),
  ).toMatchObject({
    reason: "host-key-mismatch",
  })
  expect(did).toEqual(["host-key", "host-key"])
  expect(getMachine("studio")).toBeNull()

  expect(await call("machines.add", { target: "me@studio", trust: [KEY] })).toEqual({
    step: "added",
    alias: "studio",
    version: "0.9.300",
  })
  expect(did.slice(2)).toEqual(["host-key", "trust", "discover"])
  expect(getMachine("studio")).toMatchObject({ strictHostKey: true, user: "me" })
})

test("a changed host key is only explained", async () => {
  const { call } = setup([{ ok: false, code: "SSH_FAILED", ssh: "host-key-changed", message: "changed" }])
  expect(await call("machines.add", { target: "studio" })).toEqual({
    step: "failed",
    target: "studio",
    reason: "host-key-changed",
  })
})

const isInstall = (one: string) => one.includes("rove.run/install.sh")

test("Rove is installed there only when asked, once for two presses, and a failed install says why", async () => {
  const { did, call } = setup([NO_ROVE])
  const offer = (await call("machines.add", { target: "studio" })) as { fix: { runs: string } }
  expect(offer).toMatchObject({ reason: "no-rove", fix: { id: "install-rove" } })
  expect(offer.fix.runs).toContain("rove.run/install.sh")
  expect(did.filter(isInstall)).toHaveLength(0)

  const fix = { target: "studio", fix: "install-rove" }
  const [first] = await Promise.all([call("machines.add", fix), call("machines.add", fix)])
  expect(did.filter(isInstall)).toHaveLength(1)
  expect(first).toMatchObject({ reason: "no-rove", detail: "curl: could not resolve" })
})

test("a machine that is down is checked again under its own name; a second address of one is not added twice", async () => {
  addMachine("studio", { host: "studio", auth: { kind: "key" }, label: "Studio" })
  const { call } = setup([OK])
  expect(await call("machines.add", { machine: "studio" })).toMatchObject({ step: "added", alias: "studio" })
  expect(getMachine("studio")).toMatchObject({ label: "Studio", checkedAt: expect.any(String) })
  expect(await call("machines.add", { target: "10.0.0.7" })).toMatchObject({ alias: "studio", already: true })
})

test("a computer with this one's name and home is another computer unless its daemon is this one's", async () => {
  const twin = { ...OK, status: { ...OK.status, hostname: hostname(), homeDir: homeDir() } }
  const add = (rpc: () => Promise<unknown>) => setup([twin], null, rpc).call("machines.add", { target: "me@twin" })
  expect(await add(async () => ({ daemonPid: 7 }))).toMatchObject({ step: "failed", reason: "this-machine" })
  expect(await add(async () => ({ daemonPid: 8 }))).toMatchObject({ step: "added" })
  removeMachine("twin")
  expect(await add(() => Promise.reject(new Error("no daemon")))).toMatchObject({ step: "added" })
})

test("rename keeps the alias sessions use; remove forgets the machine, and a second press is not an error", async () => {
  addMachine("studio", { host: "studio", auth: { kind: "key" } })
  const { call } = setup([OK])
  await call("machines.rename", { machine: "studio", name: " 书房 " })
  expect(getMachine("studio")).toMatchObject({ host: "studio", label: "书房" })
  expect(await Promise.all([1, 2].map(() => call("machines.remove", { machine: "studio" })))).toEqual([
    { ok: true },
    { ok: true },
  ])
  expect(getMachine("studio")).toBeNull()
})
