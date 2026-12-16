import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ installMod: vi.fn() }))

vi.mock("../../src/cli/mod/mod-install.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/cli/mod/mod-install.ts")>()),
  installMod: mocks.installMod,
}))

import { runModSubcommand } from "../../src/cli/mod/mod-cmd.ts"
import { prepareModInstall } from "../../src/cli/mod/mod-install.ts"

describe("mod install flag parsing", () => {
  it("passes --ref in separated, attached, and flag-before-spec forms", async () => {
    mocks.installMod.mockReset()
    mocks.installMod.mockResolvedValue("x")
    await runModSubcommand(["install", "owner/repo", "--ref", "v1.2"])
    await runModSubcommand(["install", "owner/repo", "--ref=v1.2", "--yes"])
    await runModSubcommand(["install", "--ref", "v2.0", "owner/repo"])
    expect(mocks.installMod.mock.calls).toEqual([
      ["owner/repo", { yes: false, ref: "v1.2" }],
      ["owner/repo", { yes: true, ref: "v1.2" }],
      ["owner/repo", { yes: false, ref: "v2.0" }],
    ])
  })

  it("rejects subdir path traversal and flag-like --ref values before cloning", async () => {
    await expect(prepareModInstall("owner/repo/../../outside")).rejects.toThrow(/invalid mod subdir/)
    await expect(prepareModInstall("owner/repo", { ref: "--orphan" })).rejects.toThrow(/invalid --ref/)
  })
})
