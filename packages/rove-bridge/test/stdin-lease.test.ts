import { expect, test } from "bun:test"
import { join } from "node:path"

const LEASE = join(import.meta.dir, "..", "src", "transport", "stdin-lease.ts")

function holdPort(port: number, lease?: string) {
  const script = `import { exitWithStdinHolder } from ${JSON.stringify(LEASE)}
exitWithStdinHolder(${port})
console.log("env:" + process.env.ROVE_WEB_STDIN_LEASE)
setInterval(() => {}, 1000)`
  return Bun.spawn([process.execPath, "-e", script], {
    stdin: "pipe",
    stdout: "pipe",
    env: { ...process.env, ROVE_WEB_STDIN_LEASE: lease },
  })
}

async function firstLine(stream: ReadableStream<Uint8Array>): Promise<string> {
  const { value } = await stream.getReader().read()
  return new TextDecoder().decode(value).trim()
}

test("a bridge the desktop app started ends when the app's end of stdin closes", async () => {
  const child = holdPort(47123, "47123")
  expect(await firstLine(child.stdout)).toBe("env:undefined")
  child.stdin.end()
  expect(await child.exited).toBe(0)
})

test("a lease inherited from another bridge's port is ignored", async () => {
  const child = holdPort(7890, "47123")
  expect(await firstLine(child.stdout)).toBe("env:undefined")
  child.stdin.end()
  const ended = await Promise.race([child.exited, Bun.sleep(300).then(() => "running")])
  child.kill()
  expect(ended).toBe("running")
})
