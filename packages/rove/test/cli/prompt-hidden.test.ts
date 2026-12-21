import { PassThrough } from "node:stream"
import { promptHidden } from "@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const realStdin = process.stdin

function useStdin(stream: unknown): void {
  Object.defineProperty(process, "stdin", { value: stream, configurable: true })
}

afterEach(() => {
  useStdin(realStdin)
  vi.restoreAllMocks()
})

describe("promptHidden", () => {
  it("reads a secret in raw mode without echoing typed characters to stdout", async () => {
    const rawCalls: boolean[] = []
    const stream = new PassThrough() as PassThrough & { isTTY?: boolean; setRawMode?: (mode: boolean) => void }
    stream.isTTY = true
    stream.setRawMode = (mode) => rawCalls.push(mode)
    useStdin(stream)

    let written = ""
    vi.spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
      written += chunk
      return true
    }) as never)

    const pending = promptHidden("API key: ")
    stream.write("sk-secx\u007fret\r")
    const answer = await pending

    expect(answer).toBe("sk-secret")
    expect(rawCalls).toEqual([true, false])
    expect(written).toBe("API key: \n")
    expect(written).not.toContain("sk-secret")
  })

  it("rejects on Ctrl-C and restores raw mode", async () => {
    const rawCalls: boolean[] = []
    const stream = new PassThrough() as PassThrough & { isTTY?: boolean; setRawMode?: (mode: boolean) => void }
    stream.isTTY = true
    stream.setRawMode = (mode) => rawCalls.push(mode)
    useStdin(stream)
    vi.spyOn(process.stdout, "write").mockImplementation(() => true)

    const pending = promptHidden("Password: ")
    stream.write("abc\u0003")
    await expect(pending).rejects.toThrow("cancelled")
    expect(rawCalls).toEqual([true, false])
  })

  it("rejects when stdin is not a TTY", async () => {
    const stream = new PassThrough() as PassThrough & { isTTY?: boolean }
    stream.isTTY = false
    useStdin(stream)
    await expect(promptHidden("Password: ")).rejects.toThrow("interactive terminal")
  })
})
