import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { IssuesStore } from "@sma1lboy/rove-daemon/daemon/issues-store"
import { afterEach, describe, expect, it } from "vitest"

const cleanups: string[] = []

afterEach(async () => {
  while (cleanups.length) await rm(cleanups.pop()!, { recursive: true, force: true })
})

async function fixture(): Promise<{ repo: string; store: IssuesStore; storePath: string }> {
  const parent = await mkdtemp(join(tmpdir(), "rove-issues-due-"))
  cleanups.push(parent)
  const repo = join(parent, "repo")
  execFileSync("git", ["init", "--quiet", repo])
  const storePath = join(parent, "home", ".rove", "issues.json")
  return { repo, store: new IssuesStore(storePath), storePath }
}

describe("issue due dates", () => {
  it("keeps a due date from create, changes it on update, and clears it with null", async () => {
    const { repo, store, storePath } = await fixture()
    const created = await store.mutate(repo, { type: "create", title: "Ship it", due: "2026-12-20" })
    const id = created.issues[0]!.id
    expect(created.issues[0]?.due).toBe("2026-12-20")

    const moved = await store.mutate(repo, { type: "update", id, due: "2027-01-05" })
    expect(moved.issues[0]?.due).toBe("2027-01-05")
    expect((await store.list(repo)).issues[0]?.due).toBe("2027-01-05")

    const untouched = await store.mutate(repo, { type: "update", id, title: "Ship it now" })
    expect(untouched.issues[0]?.due).toBe("2027-01-05")

    await store.mutate(repo, { type: "update", id, due: null })
    const reread = await store.list(repo)
    expect(reread.issues[0]).not.toHaveProperty("due")
    expect(await readFile(storePath, "utf8")).not.toContain('"due"')
  })

  it("refuses a date that is not on the calendar and leaves the store unchanged", async () => {
    const { repo, store } = await fixture()
    await expect(store.mutate(repo, { type: "create", title: "Bad", due: "2026-02-30" })).rejects.toThrow(
      "due must be a calendar date as YYYY-MM-DD",
    )
    await expect(store.mutate(repo, { type: "create", title: "Bad", due: null })).rejects.toThrow("due must be")
    const { issues } = await store.mutate(repo, { type: "create", title: "Good" })
    await expect(store.mutate(repo, { type: "update", id: issues[0]!.id, due: "tomorrow" })).rejects.toThrow(
      "or null to clear it",
    )
    expect((await store.list(repo)).issues.map((i) => i.title)).toEqual(["Good"])
  })
})
