import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ installPlugin: vi.fn() }))

vi.mock("../../src/cli/plugin-install.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/cli/plugin-install.ts")>()),
  installPlugin: mocks.installPlugin,
}))

import { runPluginSubcommand } from "../../src/cli/plugin-cmd.ts"
import { preparePluginInstall } from "../../src/cli/plugin-install.ts"

describe("plugin install flag parsing", () => {
  it("passes --ref in separated, attached, and flag-before-spec forms", async () => {
    mocks.installPlugin.mockReset()
    mocks.installPlugin.mockResolvedValue("x")
    await runPluginSubcommand(["install", "owner/repo", "--ref", "v1.2"])
    await runPluginSubcommand(["install", "owner/repo", "--ref=v1.2", "--yes"])
    await runPluginSubcommand(["install", "--ref", "v2.0", "owner/repo"])
    expect(mocks.installPlugin.mock.calls).toEqual([
      ["owner/repo", { yes: false, ref: "v1.2" }],
      ["owner/repo", { yes: true, ref: "v1.2" }],
      ["owner/repo", { yes: false, ref: "v2.0" }],
    ])
  })

  it("rejects subdir path traversal and flag-like --ref values before cloning", async () => {
    await expect(preparePluginInstall("owner/repo/../../outside")).rejects.toThrow(/invalid plugin subdir/)
    await expect(preparePluginInstall("owner/repo", { ref: "--orphan" })).rejects.toThrow(/invalid --ref/)
  })
})
