import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Issue, IssuesStore } from "@sma1lboy/rove-daemon/daemon/issues-store"
import { afterEach, expect, it } from "vitest"

type DeepRequired<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends string | number | boolean
    ? NonNullable<T[K]>
    : DeepRequired<NonNullable<T[K]>>
}

const FULL: DeepRequired<Issue> = {
  id: 7,
  title: "disk fixture",
  status: "hold",
  created: "2026-07-15",
  body: "the body text",
  taskId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  due: "2026-08-01",
}

const cleanups: string[] = []

afterEach(async () => {
  while (cleanups.length) await rm(cleanups.pop()!, { recursive: true, force: true })
})

async function seedStore(issues: unknown[]): Promise<{ repo: string; store: IssuesStore }> {
  const parent = await mkdtemp(join(tmpdir(), "rove-issue-fields-"))
  cleanups.push(parent)
  const repo = join(parent, "repo")
  await mkdir(repo)
  execFileSync("git", ["init", "--quiet"], { cwd: repo })

  const storePath = join(parent, "home", ".rove", "issues.json")
  await mkdir(join(parent, "home", ".rove"), { recursive: true })
  await writeFile(
    storePath,
    JSON.stringify({
      version: 1,
      repos: {
        [await realpath(join(repo, ".git"))]: { repoRoot: await realpath(repo), nextId: 99, issues },
      },
    }),
    "utf8",
  )
  return { repo, store: new IssuesStore(storePath) }
}

it("reads back every field an Issue declares", async () => {
  const { repo, store } = await seedStore([FULL])
  const read = await store.list(repo)
  expect(read.issues).toEqual([FULL])
})

it("keeps the known fields of a record carrying an unknown key, and defaults the absent ones", async () => {
  const { repo, store } = await seedStore([{ id: 3, title: "from a newer Rove", futureField: { nested: true } }])
  const read = await store.list(repo)
  expect(read.issues).toEqual([{ id: 3, title: "from a newer Rove", status: "open", created: "", body: "" }])
})
