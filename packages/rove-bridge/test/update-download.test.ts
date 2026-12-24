import { afterEach, expect, test } from "bun:test"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createUpdateOps } from "../src/ops/machines/update.ts"

const { PATH, ROVE_HOME_DIR } = process.env
const root = mkdtempSync(join(tmpdir(), "rove-web-update-"))
afterEach(() => {
  process.env.PATH = PATH
  if (ROVE_HOME_DIR === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = ROVE_HOME_DIR
  rmSync(root, { recursive: true, force: true })
})

test.skipIf(process.platform === "win32")(
  "the page's update button reports a download that failed, not an install",
  async () => {
    writeFileSync(join(root, "curl"), "#!/bin/sh\necho 'curl: (7) Failed to connect' >&2\nexit 7\n")
    chmodSync(join(root, "curl"), 0o755)
    process.env.PATH = `${root}:/usr/bin:/bin`
    process.env.ROVE_HOME_DIR = root
    const ops = createUpdateOps()
    const call = (op: string) =>
      ops[op]?.run({}, {} as never) as Promise<{ status: { code: number | null; output: string } }>
    await call("update.run")
    let { status } = await call("update.status")
    while (status.code === null) {
      await Bun.sleep(10)
      status = (await call("update.status")).status
    }
    expect(status.code).toBe(1)
    expect(status.output).toContain("curl: (7)")
    expect(status.output).toContain("nothing was installed")
  },
)
