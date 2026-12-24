import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test, vi } from "vitest"
import { INBOUND_KEY, inboundClassOf, inboundRefusal } from "../../src/cli/api/inbound.ts"
import { runMachineSubcommand } from "../../src/cli/machine/machine-cmd.ts"
import { relayGate } from "../../src/machines/relay-gate.ts"

describe("inbound policy for forwarded verbs", () => {
  test("verbs are judged by their group, and land/publish by their own class", () => {
    expect(inboundClassOf("get-task")).toBe("read")
    expect(inboundClassOf("add")).toBe("create")
    expect(inboundClassOf("land")).toBe("land")
    expect(inboundClassOf("publish")).toBe("land")
    expect(inboundClassOf("no-such-verb")).toBeNull()
  })

  test("nothing is denied by default, landing included", () => {
    expect(inboundRefusal("land", {})).toBeNull()
    expect(inboundRefusal("add", {})).toBeNull()
  })

  test("a denied class refuses exactly its verbs", () => {
    const state = { [INBOUND_KEY]: { deny: ["land"] } }
    expect(inboundRefusal("publish", state)).toBe("land")
    expect(inboundRefusal("land", state)).toBe("land")
    expect(inboundRefusal("get-task", state)).toBeNull()
  })
})

describe("inbound policy for a computer paired through the relay", () => {
  const ask = (name: string, denied: string[]) => relayGate(() => denied)({ stream: "daemon", name, payload: {} })
  const changes = ["write", "create", "rename", "remove", "restore", "restoreVersion", "follow"]

  test.each(changes)("deny edit refuses doc.%s and still lets documents be read", (name) => {
    expect(ask(`doc.${name}`, ["edit"])).toMatchObject({ cls: "edit" })
    expect(ask(`doc.${name}`, [])).toBeNull()
    expect(ask("doc.read", ["edit"])).toBeNull()
  })
})

test("denying terminals says what else still lets another machine run commands", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-inbound-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  const out = vi.spyOn(process.stdout, "write").mockReturnValue(true)
  const deny = async (cls: string) => {
    out.mockClear()
    await runMachineSubcommand(["inbound", "deny", cls])
    return out.mock.calls.join("")
  }
  try {
    expect(await deny("terminals")).toContain("also deny: create, drive, edit, workitems, routine, land")
    for (const cls of ["create", "drive", "edit", "workitems", "routine", "land"])
      expect(await deny(cls)).not.toContain("also deny")
    expect(await deny("terminals")).not.toContain("also deny")
  } finally {
    out.mockRestore()
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  }
})
