import { describe, expect, it, spyOn } from "bun:test"
import { runLarkCli } from "../src/cli.ts"

class ExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit(${code})`)
  }
}

describe("rove lark cli guards", () => {
  it("prints usage for verb --help without running or mutating config", async () => {
    const out: string[] = []
    const outSpy = spyOn(process.stdout, "write").mockImplementation(((s: string) => {
      out.push(s)
      return true
    }) as never)
    const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new ExitError(code)
    }) as never)
    try {
      await runLarkCli(["allow", "--help"])
      await runLarkCli(["tone", "--help"])
      expect(out.join("")).toContain("Usage: rove lark")
      expect(exitSpy).not.toHaveBeenCalled()
    } finally {
      outSpy.mockRestore()
      exitSpy.mockRestore()
    }
  })

  it("rejects bad --brand and unknown flags with exit 2", async () => {
    const errSpy = spyOn(process.stderr, "write").mockImplementation(() => true)
    const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new ExitError(code)
    }) as never)
    try {
      await expect(runLarkCli(["connect", "--brand=invalid"])).rejects.toThrow("exit(2)")
      await expect(runLarkCli(["allow"])).rejects.toThrow("exit(2)")
      await expect(runLarkCli(["allow", "--bogus"])).rejects.toThrow("exit(2)")
    } finally {
      errSpy.mockRestore()
      exitSpy.mockRestore()
    }
  })
})
