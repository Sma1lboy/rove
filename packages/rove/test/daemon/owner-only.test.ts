import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-daemon/compat-env.ts"
import {
  OWNER_ONLY_DIR_MODE,
  OWNER_ONLY_FILE_MODE,
  ensureOwnerOnlyDir,
  ensureOwnerOnlyStateDir,
  tightenFilePermissions,
} from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("owner-only state tree", () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "rove-owner-only-"))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  function mode(path: string): number {
    return statSync(path).mode & 0o777
  }

  it("repairs a directory that already exists at a world-readable mode", async () => {
    const dir = join(root, "state")
    mkdirSync(dir, { mode: 0o755 })
    expect(mode(dir)).toBe(0o755)

    await ensureOwnerOnlyDir(dir)

    expect(mode(dir)).toBe(OWNER_ONLY_DIR_MODE)
    expect(mode(dir)).toBe(0o700)
  })

  it("creates a missing tree owner-only in the first place", async () => {
    const dir = join(root, "fresh", "nested")

    await ensureOwnerOnlyDir(dir)

    expect(mode(dir)).toBe(0o700)
  })

  it("tightens `<home>/.rove` — the directory the socket's security rests on", async () => {
    const stateDir = join(root, ROVE_STATE_DIR_BASENAME)
    mkdirSync(stateDir, { mode: 0o777 })

    await ensureOwnerOnlyStateDir(root)

    expect(mode(stateDir)).toBe(0o700)
  })

  it("tightens an existing group/world-readable file to 0600", async () => {
    const file = join(root, "web-token")
    writeFileSync(file, "secret", { mode: 0o644 })
    expect(mode(file)).toBe(0o644)

    await tightenFilePermissions(file)

    expect(mode(file)).toBe(OWNER_ONLY_FILE_MODE)
    expect(mode(file)).toBe(0o600)
  })
})
