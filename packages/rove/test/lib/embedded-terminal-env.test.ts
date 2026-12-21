import { dropParentAgentSession, embeddedTerminalEnv } from "@sma1lboy/rove-daemon/daemon/pty/pty-env.js"
import { describe, expect, it } from "vitest"

describe("embeddedTerminalEnv", () => {
  it("removes the outer terminal identity while retaining capabilities and overrides", () => {
    const base = {
      TERM_PROGRAM: "iTerm.app",
      TERM_PROGRAM_VERSION: "3.6.11",
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      HOME: "/home/test",
    }

    const result = embeddedTerminalEnv(base, { ROVE_TERMINAL_PTY: "1" })

    expect(result).toEqual({
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      HOME: "/home/test",
      ROVE_TERMINAL_PTY: "1",
    })
    expect(base.TERM_PROGRAM).toBe("iTerm.app")
  })

  it("drops a colour-off switch inherited from whichever client started the host", () => {
    const result = embeddedTerminalEnv({ NO_COLOR: "1", FORCE_COLOR: "0", HOME: "/home/test" })

    expect(result).toEqual({ HOME: "/home/test" })
    expect(embeddedTerminalEnv({ FORCE_COLOR: "3" })).toEqual({ FORCE_COLOR: "3" })
  })

  it("removes fallback identity channels apps use once TERM_PROGRAM is gone", () => {
    const result = embeddedTerminalEnv({
      LC_TERMINAL: "iTerm2",
      LC_TERMINAL_VERSION: "3.5.11",
      ITERM_SESSION_ID: "w0t0p0:UUID",
      ITERM_PROFILE: "Default",
      TERM_SESSION_ID: "w0t0p0:UUID",
      TERM_FEATURES: "T3LrMSc7UUw9Ts3BFGsSyHNoSxF",
      __CFBundleIdentifier: "com.googlecode.iterm2",
      HOME: "/home/test",
    })

    expect(result).toEqual({ HOME: "/home/test" })
  })

  it("drops the agent session Rove was started from, so its engines save their own transcripts", () => {
    const result = embeddedTerminalEnv({
      CLAUDE_CODE_CHILD_SESSION: "1",
      CLAUDE_CODE_SESSION_ID: "286d3bec-8bcd-496b-8b09-c3b5b31f6949",
      CLAUDE_CODE_SESSION_ATTENDED: "1",
      CLAUDECODE: "1",
      CLAUDE_PID: "26296",
      CLAUDE_CONFIG_DIR: "/home/test/.claude-cpa",
      HOME: "/home/test",
    })

    expect(result).toEqual({ CLAUDE_CONFIG_DIR: "/home/test/.claude-cpa", HOME: "/home/test" })
  })

  it("a daemon or PTY host started inside an agent session forgets it at boot", () => {
    const env: Record<string, string | undefined> = {
      CLAUDE_CODE_CHILD_SESSION: "1",
      CLAUDE_CODE_SESSION_ID: "9a390036-73ce-41ca-9d99-d98ffc8d25c7",
      CLAUDE_CONFIG_DIR: "/home/test/.claude-cpa",
      HOME: "/home/test",
    }

    dropParentAgentSession(env)

    expect(env).toEqual({ CLAUDE_CONFIG_DIR: "/home/test/.claude-cpa", HOME: "/home/test" })
  })
})
