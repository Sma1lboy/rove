import { forwardVerb } from "@sma1lboy/rove-core/machines/forward.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, expect, it, vi } from "vitest"

const target = { alias: "box", host: "example", auth: { kind: "key" as const } }
afterEach(() => {
  vi.restoreAllMocks()
})
it("never substitutes a remote publish for verified land", async () => {
  const rpc = vi.spyOn(RoveDaemonClient.prototype, "request").mockResolvedValue({ ok: true })
  for (const verify of [true, "true", "1", "yes"]) {
    const result = await forwardVerb(target, "land", { "task-id": "t1", verify }, "unused")
    expect(result).toMatchObject({ ok: false, error: { code: "VERIFY_UNSUPPORTED" } })
  }
  expect(rpc).not.toHaveBeenCalled()
})
it("keeps remote land's plain publish and read-only preflight paths", async () => {
  vi.spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never)
  const rpc = vi.spyOn(RoveDaemonClient.prototype, "request").mockResolvedValue({ ok: true })
  await forwardVerb(target, "land", { "task-id": "t1", verify: false }, "unused")
  await forwardVerb(target, "land", { "task-id": "t1", verify: true, "dry-run": "true" }, "unused")
  expect(rpc).toHaveBeenNthCalledWith(1, "api.invoke", expect.objectContaining({ verb: "publish" }))
  expect(rpc).toHaveBeenNthCalledWith(
    2,
    "api.invoke",
    expect.objectContaining({ verb: "land", params: expect.objectContaining({ "dry-run": "true" }) }),
  )
})

it("names the repositories an older machine left unpushed instead of passing its success on", async () => {
  vi.spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never)
  const old = { branch: "feat", pushed: true, pr: { url: "https://x/1" } }
  const extraRepos = [{ name: "api", repo: "/far/api", branch: "feat", worktreePath: "/wt/api" }]
  vi.spyOn(RoveDaemonClient.prototype, "request").mockImplementation(async (name) =>
    name === "task.get"
      ? { task: { id: "t1", repo: "/far/web", branch: "feat", worktreePath: "/wt/web", extraRepos } }
      : { ok: true, result: old },
  )
  for (const verb of ["land", "publish"]) {
    const reply = await forwardVerb(target, verb, { "task-id": "t1" }, "unused")
    expect(reply).toMatchObject({
      ok: true,
      result: {
        repos: [
          { name: "web", pushed: true, pr: old.pr },
          { name: "api", pushed: false, error: expect.stringContaining("too old") },
        ],
      },
    })
  }
})
