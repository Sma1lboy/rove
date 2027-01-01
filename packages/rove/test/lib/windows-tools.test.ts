import { createHash } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { downloadChecked } from "@sma1lboy/rove-core/lib/node/process/windows-tools.ts"
import { expect, it } from "vitest"

it("a download is used only when it is the exact file Rove names", async () => {
  const folder = mkdtempSync(join(tmpdir(), "rove-download-"))
  const body = Buffer.alloc(2_000_000, "git")
  const server = createServer((_req, res) => res.end(body))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/setup.exe`
  const sha256 = createHash("sha256").update(body).digest("hex")
  const said: string[] = []
  const get = (hash: string) =>
    downloadChecked({ url, sha256: hash }, join(folder, "setup.exe"), "Git for Windows", (line) => said.push(line))
  try {
    await get(sha256)
    expect(said.at(-1)).toBe("Downloading Git for Windows: 2 of 2 MB")
    await expect(get("0".repeat(64))).rejects.toThrow("not the file Rove expects")
  } finally {
    server.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
