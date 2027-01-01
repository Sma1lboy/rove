import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { interruptedContinuePrompt } from "@sma1lboy/rove-api/cli/api/tabs/interrupted-turns.ts"
import { ROVE_SENT } from "@sma1lboy/rove-core/bots/quiet.ts"
import { missingDependenciesCoda } from "@sma1lboy/rove-core/state/repos/repo-init.ts"
import { quotaResumeContinuePrompt } from "@sma1lboy/rove-daemon/daemon/quota/quota-resume.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

describe("quota resume (no user text in hand — reads the stored observation)", () => {
  test("a task whose user writes Chinese resumes in Chinese", () => {
    expect(quotaResumeContinuePrompt("zh")).toContain("继续这个任务")
  })

  test("English, and no observation at all, both read English", () => {
    expect(quotaResumeContinuePrompt("en")).toContain("Continue the task")
    expect(quotaResumeContinuePrompt(undefined)).toContain("Continue the task")
  })

  test("both messages Rove sends to continue a session carry the header its chat shows as Rove's own row", () => {
    const sent = [quotaResumeContinuePrompt("zh"), interruptedContinuePrompt("zh"), interruptedContinuePrompt("en")]
    expect(sent.map((text) => ROVE_SENT.exec(text)?.[1])).toEqual(["CONTINUE", "CONTINUE", "CONTINUE"])
  })
})

describe("missing-dependencies coda (user text one line away)", () => {
  let worktree: string

  beforeEach(() => {
    worktree = mkdtempSync(join(tmpdir(), "rove-deps-"))
    writeFileSync(join(worktree, "bun.lock"), "")
  })

  afterEach(() => rmSync(worktree, { recursive: true, force: true }))

  test("follows the language of the prompt it rides behind", () => {
    expect(missingDependenciesCoda(worktree, "zh")).toContain("没有装依赖")
    expect(missingDependenciesCoda(worktree, "en")).toContain("no installed dependencies")
    expect(missingDependenciesCoda(worktree, undefined)).toContain("no installed dependencies")
  })

  test("names the missing directory in either language", () => {
    expect(missingDependenciesCoda(worktree, "zh")).toContain("node_modules")
    expect(missingDependenciesCoda(worktree, "en")).toContain("node_modules")
  })
})
