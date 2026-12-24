import { mkdtempSync, truncateSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type ExecHost, LocalExecHost, RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { expect, test } from "vitest"

const local = new LocalExecHost()
let sent = 0
const hosts: [string, ExecHost][] = [
  ["this computer", local],
  [
    "another computer",
    new RemoteExecHost(
      { host: "h", user: "u", auth: { kind: "key" }, controlPath: "/nowhere" },
      () => ({ stdout: "", stderr: "", exitCode: 0 }),
      async (argv) => {
        const said = await local.run(["sh", "-c", argv.at(-1) ?? ""], { cwd: "/" })
        sent = said.stdout.length
        return said
      },
    ),
  ],
]

test.each(hosts)("a file is read up to a limit in bytes, or not at all, on %s", async (_where, host) => {
  const dir = mkdtempSync(join(tmpdir(), "rove-read-limit-"))
  const file = join(dir, "it's a [file].txt")
  const read = async (content: string | Buffer, limit: number) => {
    writeFileSync(file, content)
    return host.readFile(file, limit)
  }
  expect(await read("", 4)).toBe("")
  expect(await read("1234", 4)).toBe("1234")
  expect(await read("12345", 4)).toBeNull()
  expect(await read("héé", 5)).toBe("héé")
  expect(await read("hééé", 5)).toBeNull()
  expect(await read(Buffer.alloc(5, 0xff), 5)).toHaveLength(5)
  const long = "line\n".repeat(60_000)
  expect(await read(long, long.length)).toBe(long)
  expect(await read(long, long.length - 1)).toBeNull()
  expect(await host.readFile(join(dir, "none"), 4)).toBeNull()
  expect(await host.readFile(dir, 4)).toBeNull()
})

test.each(hosts)("reading a far larger file stops at the limit, on %s", async (_where, host) => {
  const file = join(mkdtempSync(join(tmpdir(), "rove-read-limit-")), "long.log")
  writeFileSync(file, "")
  truncateSync(file, 400 * 1024 * 1024)
  sent = 0
  const before = process.resourceUsage().maxRSS
  expect(await host.readFile(file, 1024)).toBeNull()
  expect(process.resourceUsage().maxRSS - before).toBeLessThan(100 * 1024)
  expect(sent).toBeLessThanOrEqual(1024)
})
