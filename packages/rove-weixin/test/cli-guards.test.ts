import { describe, expect, it, spyOn } from "bun:test"
import { runWeixinCli } from "../src/cli.ts"

class ExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit(${code})`)
  }
}

describe("rove weixin cli guards", () => {
  it("prints usage on send --help instead of sending a WeChat message", async () => {
    const out: string[] = []
    const outSpy = spyOn(process.stdout, "write").mockImplementation(((s: string) => {
      out.push(s)
      return true
    }) as never)
    const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new ExitError(code)
    }) as never)
    try {
      await runWeixinCli(["send", "--help"])
      await runWeixinCli(["allow", "--help"])
      expect(out.join("")).toContain("Usage: rove weixin")
      expect(exitSpy).not.toHaveBeenCalled()
    } finally {
      outSpy.mockRestore()
      exitSpy.mockRestore()
    }
  })

  it("rejects unknown flags and missing -s/-f values with exit 2", async () => {
    const errSpy = spyOn(process.stderr, "write").mockImplementation(() => true)
    const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new ExitError(code)
    }) as never)
    try {
      await expect(runWeixinCli(["send", "--bogus"])).rejects.toThrow("exit(2)")
      await expect(runWeixinCli(["send", "-s"])).rejects.toThrow("exit(2)")
      await expect(runWeixinCli(["send", "-f"])).rejects.toThrow("exit(2)")
      await expect(runWeixinCli(["allow", "--bogus"])).rejects.toThrow("exit(2)")
    } finally {
      errSpy.mockRestore()
      exitSpy.mockRestore()
    }
  })
})
