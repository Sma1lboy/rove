import { describe, expect, it } from "vitest"
import { buildReportBundle, reportEnvLines } from "../../src/cli/doctor/doctor-report.ts"

describe("buildReportBundle", () => {
  it("captures ROVE_*, ROVE_* + known env keys but never arbitrary secrets", () => {
    const lines = reportEnvLines({
      ROVE_HOME_DIR: "/tmp/rove-home",
      TERM: "xterm",
      SECRET_TOKEN: "hunter2",
    })
    expect(lines).toContain("ROVE_HOME_DIR=/tmp/rove-home")
    expect(lines).toContain("TERM=xterm")
    expect(lines.some((l) => l.startsWith("SECRET_TOKEN"))).toBe(false)
  })

  it("redacts the value of an unknown ROVE_/ROVE_ var while keeping it listed", () => {
    const lines = reportEnvLines({
      ROVE_GH_PAT: "ghp_realtokenvaluehere",
      ROVE_MOD_OPENAI_KEY: "sk-live-abc123",
      ROVE_HOME_DIR: "/tmp/rove-home",
    })
    expect(lines).toContain("ROVE_GH_PAT=(set)")
    expect(lines).toContain("ROVE_MOD_OPENAI_KEY=(set)")
    const text = lines.join("\n")
    expect(text).not.toContain("ghp_realtokenvaluehere")
    expect(text).not.toContain("sk-live-abc123")
    expect(lines).toContain("ROVE_HOME_DIR=/tmp/rove-home")
  })

  it("distinguishes an unset allowlisted key from a redacted set one", () => {
    const lines = reportEnvLines({ ROVE_SECRET_THING: "" })
    expect(lines).toContain("ROVE_SECRET_THING=(set)")
    expect(lines).toContain("SHELL=(unset)")
  })

  it("never leaks an unknown var's value through the assembled bundle", () => {
    const text = buildReportBundle(["rove doctor"], {
      generatedAt: "2026-07-15T00:00:00.000Z",
      env: { ROVE_ANTHROPIC_API_KEY: "sk-ant-secret" },
      daemonLog: "",
      ptyLog: "",
    })
    expect(text).toContain("ROVE_ANTHROPIC_API_KEY=(set)")
    expect(text).not.toContain("sk-ant-secret")
  })
})
