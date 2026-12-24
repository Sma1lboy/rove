import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type HostedSessionRpc,
  awaitPasteReady,
  writeHostedPrompt,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"

const hosts: PtyHost[] = []
const dirs: string[] = []

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.killAll()))
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-large-prompt-"))
  dirs.push(dir)
  return dir
}

function deliveryRpc(host: PtyHost): HostedSessionRpc {
  return {
    request: async <T>(name: string, payload?: unknown): Promise<T> => {
      const p = payload as { key: string; data?: string; sinceOffset?: number; preamble?: boolean }
      if (name === "pty.peek") return host.peek(p.key, p.sinceOffset, p.preamble) as T
      if (name === "pty.write") {
        host.write(p.key, p.data ?? "")
        return {} as T
      }
      throw new Error(`delivery used forbidden rpc: ${name}`)
    },
  }
}

function spawnFakeEngine(host: PtyHost, key: string, sink: string, coldMs: number): void {
  host.open(
    key,
    {
      cwd: "/tmp",
      command: ["/bin/sh", "-c", `sleep ${coldMs / 1000}; stty raw -echo; printf '\\033[?2004h'; cat > ${sink}`],
      cols: 120,
      rows: 30,
    },
    {},
    () => {},
  )
}

function received(sink: string): string {
  const raw = readFileSync(sink, "utf8")
  return raw.replaceAll("\x1b[200~", "").replaceAll("\x1b[201~", "").replace(/\r$/, "")
}

async function drained(sink: string, done: (got: string) => boolean, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline && !(existsSync(sink) && done(received(sink)))) {
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

const BIG_PROMPT = `analyze this repo. ${"padding words to reach the incident size. ".repeat(210)}TAIL-MARKER-7Q`

describe("large prompt delivery into a cold engine", () => {
  test("the prompt arrives WHOLE, tail included", async () => {
    expect(Buffer.byteLength(BIG_PROMPT)).toBeGreaterThan(8_000)
    const host = new PtyHost({})
    hosts.push(host)
    const sink = join(scratch(), "got.txt")
    spawnFakeEngine(host, "t1::tab-1", sink, 1_600)

    const { bytes } = (await writeHostedPrompt(deliveryRpc(host), "t1::tab-1", BIG_PROMPT)) ?? { bytes: 0 }
    await drained(sink, (got) => got.endsWith("TAIL-MARKER-7Q"))

    const got = received(sink)
    expect(got.length).toBe(BIG_PROMPT.length)
    expect(got).toBe(BIG_PROMPT)
    expect(got.endsWith("TAIL-MARKER-7Q")).toBe(true)
    expect(bytes).toBeGreaterThan(8_000)
  }, 30_000)

  test("readiness is observed, not slept for: it waits past a 1500ms-style settle", async () => {
    const host = new PtyHost({})
    hosts.push(host)
    const sink = join(scratch(), "ready.txt")
    spawnFakeEngine(host, "t2::tab-1", sink, 1_800)

    const start = Date.now()
    const ready = await awaitPasteReady(deliveryRpc(host), "t2::tab-1", { timeoutMs: 10_000 })
    const waited = Date.now() - start

    expect(ready).toBe(true)
    expect(waited).toBeGreaterThan(1_500)
  }, 30_000)

  test("a session whose paste-mode announcement has scrolled out of the buffer still gets one wrapped message", async () => {
    const host = new PtyHost({ scrollbackCap: 4096 })
    hosts.push(host)
    const sink = join(scratch(), "peer.txt")
    const chatter = "yes 'a long-lived session keeps printing' | head -c 65536"
    host.open(
      "t4::tab-1",
      { cwd: "/tmp", command: ["/bin/sh", "-c", `stty raw -echo; printf '\\033[?2004h'; ${chatter}; cat > ${sink}`] },
      {},
      () => {},
    )
    const rpc = deliveryRpc(host)
    const gone = (): boolean => !Buffer.from(host.peek("t4::tab-1").data, "base64").includes("\x1b[?2004h")
    for (const deadline = Date.now() + 10_000; Date.now() < deadline && !gone(); ) await Bun.sleep(25)
    expect(gone()).toBe(true)

    const prompt = `[ROVE PEER] from task A (reply: \`${"bun --conditions=browser /long/path/rove.ts ".repeat(4)}api send\`)\n\nsucceeded: merged\nline two`
    await writeHostedPrompt(rpc, "t4::tab-1", prompt, {
      ready: await awaitPasteReady(rpc, "t4::tab-1", { timeoutMs: 500 }),
    })
    await drained(sink, (got) => got.endsWith("line two"))

    expect(readFileSync(sink, "utf8")).toBe(`\x1b[200~${prompt}\x1b[201~\r`)
  }, 30_000)

  test("writing into the canonical window truncates at the tty buffer (the bug)", async () => {
    const host = new PtyHost({})
    hosts.push(host)
    const sink = join(scratch(), "lost.txt")
    spawnFakeEngine(host, "t3::tab-1", sink, 1_600)

    host.write("t3::tab-1", `\x1b[200~${BIG_PROMPT}\x1b[201~`)
    await drained(sink, (got) => got.length > 0)

    const got = received(sink)
    expect(got.length).toBeLessThan(BIG_PROMPT.length)
    expect(got.endsWith("TAIL-MARKER-7Q")).toBe(false)
    expect(got.length).toBeGreaterThan(0)
    expect(BIG_PROMPT.startsWith(got.slice(0, 200))).toBe(true)
  }, 30_000)
})
