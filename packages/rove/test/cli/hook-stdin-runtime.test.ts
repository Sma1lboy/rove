import { PassThrough } from "node:stream"
import { readStdinText } from "@sma1lboy/rove-api/cli/hook-cmd.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

function pipedStdin(text: string): PassThrough {
  const stream = new PassThrough()
  stream.end(text)
  return stream
}

const realStdin = process.stdin

function useStdin(stream: unknown): void {
  Object.defineProperty(process, "stdin", { value: stream, configurable: true })
}

afterEach(() => {
  useStdin(realStdin)
  vi.unstubAllGlobals()
})

describe("readStdinText", () => {
  it("reads a piped payload with no Bun global — the published CLI's runtime", async () => {
    expect((globalThis as { Bun?: unknown }).Bun).toBeUndefined()
    useStdin(pipedStdin('{"session_id":"s1","cwd":"/repo"}'))
    expect(await readStdinText()).toBe('{"session_id":"s1","cwd":"/repo"}')
  })

  it("returns empty for an empty pipe rather than hanging", async () => {
    useStdin(pipedStdin(""))
    expect(await readStdinText()).toBe("")
  })

  it("does not wait on a TTY", async () => {
    const tty = new PassThrough() as PassThrough & { isTTY?: boolean }
    tty.isTTY = true
    useStdin(tty)
    expect(await readStdinText()).toBe("")
  })
})

describe("readStdinText with a completeness predicate", () => {
  function unclosedStdin(text: string): PassThrough {
    const stream = new PassThrough()
    stream.write(text)
    return stream
  }

  const completeJson = (text: string): boolean => {
    try {
      JSON.parse(text)
      return true
    } catch {
      return false
    }
  }

  function feeding(stream: PassThrough, pieces: string[]): (text: string) => boolean {
    return (text) => {
      const next = pieces.shift()
      if (next !== undefined) stream.write(next)
      return completeJson(text)
    }
  }

  it("returns the payload from a writer that never closes the pipe", async () => {
    useStdin(unclosedStdin('{"sessionId":"s1","cwd":"/repo"}'))
    expect(await readStdinText(completeJson)).toBe('{"sessionId":"s1","cwd":"/repo"}')
  })

  it("keeps reading while the document is still arriving in pieces", async () => {
    const stream = new PassThrough()
    stream.write('{"sessionId":')
    useStdin(stream)
    expect(await readStdinText(feeding(stream, ['"s1"}']))).toBe('{"sessionId":"s1"}')
  })

  it("still reads a closing writer to EOF, predicate or not", async () => {
    useStdin(pipedStdin('{"session_id":"s1"}'))
    expect(await readStdinText(completeJson)).toBe('{"session_id":"s1"}')
    useStdin(pipedStdin('{"session_id":"s1"}'))
    expect(await readStdinText()).toBe('{"session_id":"s1"}')
  })

  it("does not stop early on text that is not yet a document", async () => {
    useStdin(pipedStdin("not json at all"))
    expect(await readStdinText(completeJson)).toBe("not json at all")
  })

  it("does not treat an empty or blank buffer as complete", async () => {
    const stream = new PassThrough()
    stream.write("")
    stream.write("   ")
    useStdin(stream)
    expect(await readStdinText(feeding(stream, ['{"sessionId":"s1"}']))).toBe('   {"sessionId":"s1"}')
  })

  it("does not wait on a TTY even when globalThis.Bun is present", async () => {
    const tty = new PassThrough() as PassThrough & { isTTY?: boolean }
    tty.isTTY = true
    useStdin(tty)
    const bunText = vi.fn(() => new Promise<string>(() => {}))
    vi.stubGlobal("Bun", { stdin: { text: bunText } })
    expect(await readStdinText()).toBe("")
    expect(bunText).not.toHaveBeenCalled()
  })

  it("streams Bun.stdin.stream() for completeness predicates instead of blocking on Bun.stdin.text()", async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"sessionId":"s1"}'))
      },
    })
    const bunText = vi.fn(() => new Promise<string>(() => {}))
    vi.stubGlobal("Bun", { stdin: { text: bunText, stream: () => stream } })
    expect(await readStdinText((text) => text.endsWith("}"))).toBe('{"sessionId":"s1"}')
    expect(bunText).not.toHaveBeenCalled()
  })
})
