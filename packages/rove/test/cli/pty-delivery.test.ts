import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { deliverHostedPrompt, deliverToKey } from "@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { worktreeInitMarkerPath } from "@sma1lboy/rove-core/env.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it } from "vitest"
import { INPUT_SCREEN } from "../engine/input-screen.ts"

function session(key: string, command: string[], alive = true): PtySessionInfo {
  return { key, alive, pid: alive ? 123 : null, command, title: "" }
}

function psWith(child: string): () => Promise<string> {
  return async () => `123 1 -zsh\n456 123 ${child}\n`
}

function readyPeek(echo = ""): { exists: boolean; alive: boolean; data: string; offset: number } {
  return { exists: true, alive: true, data: Buffer.from(`${INPUT_SCREEN}${echo}`).toString("base64"), offset: 0 }
}

function echoingPeek(): { seen: () => string; onWrite: (data: string) => void; peek: () => unknown } {
  let buffer = ""
  return {
    seen: () => buffer,
    onWrite: (data: string) => {
      buffer += data
    },
    peek: () => readyPeek(buffer),
  }
}

describe("deliverToKey", () => {
  function recorder() {
    const calls: Array<{ name: string; payload: unknown }> = []
    const engine = echoingPeek()
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push({ name, payload })
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        return { written: true } as T
      },
    }
    return { rpc, calls }
  }

  it("peeks (never attaches/resizes) then writes bracketed prompt + deferred CR", async () => {
    const { rpc, calls } = recorder()
    const ok = await deliverToKey(rpc, "t1::tab-1", "do the thing")
    expect(ok).toMatchObject({ ready: true, confirmed: true })
    const did = calls.filter((c) => c.name !== "pty.list")
    expect(did.map((c) => c.name)).toEqual(["pty.peek", "pty.peek", "pty.write", "pty.write", "pty.peek"])
    expect(did[0].payload).toEqual({ key: "t1::tab-1" })
    expect(did[2].payload).toEqual({ key: "t1::tab-1", data: "\x1b[200~do the thing\x1b[201~" })
    expect(did[3].payload).toEqual({ key: "t1::tab-1", data: "\r" })
  })

  it("returns false without writing when the session is dead", async () => {
    const calls: Array<{ name: string }> = []
    const rpc = {
      request: async <T>(name: string): Promise<T> => {
        calls.push({ name })
        if (name === "pty.peek") return { exists: true, alive: false, data: "", offset: 0 } as T
        return {} as T
      },
    }
    expect(await deliverToKey(rpc, "t1::tab-1", "x")).toBeNull()
    expect(calls.map((c) => c.name)).toEqual(["pty.peek"])
  })
})

describe("deliverHostedPrompt", () => {
  it("starts the canonical engine session with the explicit prompt already in its launch argv", async () => {
    const calls: Array<{ name: string; payload: unknown }> = []
    let opened = false
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push({ name, payload })
        if (name === "pty.list") return { sessions: opened ? [session("t1::tab-1", ["claude 'fix it'"])] : [] } as T
        if (name === "pty.open") {
          opened = true
          return { replay: "", alive: true, created: true } as T
        }
        return {} as T
      },
    }

    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "fix it",
      { key: "t1::tab-1", command: ["/bin/zsh", "-ilc", "claude 'fix it'"] },
      { snapshot: psWith("claude") },
    )

    expect(calls.map((call) => call.name)).toEqual(["pty.list", "pty.open", "pty.list", "pty.detach"])
    expect(calls[1].payload).toMatchObject({
      key: "t1::tab-1",
      cwd: "/wt/t1",
      command: ["/bin/zsh", "-ilc", "claude 'fix it'"],
    })
    expect(result).toEqual({
      session: "t1::tab-1",
      pane: "t1::tab-1",
      started: true,
      engineReady: true,
      delivered: true,
    })
  })

  it("does not report engineReady/delivered from a session that holds no engine", async () => {
    const rpc = {
      request: async <T>(name: string): Promise<T> => {
        if (name === "pty.list") return { sessions: [session("t1::tab-1", ["claude 'go'"], false)] } as T
        if (name === "pty.open") return { replay: "", alive: true, created: true } as T
        if (name === "pty.peek")
          return {
            exists: true,
            alive: false,
            data: Buffer.from("⚠ Engine exited (code 127). Check Settings → Engines.").toString("base64"),
            offset: 0,
          } as T
        return {} as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["/nope/does-not-exist"] },
      { snapshot: psWith("/bin/zsh") },
    )
    expect(result).toMatchObject({ started: true, engineReady: false, delivered: false })
    expect(result.failure).toEqual({ cause: "unknown", engine: "Claude" })
  })

  it("names why the engine did not start when the first message waits to be pasted", async () => {
    const said =
      "Not logged in · Please run /login\r\n\r\n  ⚠ Engine exited (code 1). The lines above say why; this tab is now a shell.\r\n"
    const rpc = {
      request: async <T>(name: string): Promise<T> => {
        if (name === "pty.list") return { sessions: [session("t1::tab-1", ["claude"], false)] } as T
        if (name === "pty.open") return { replay: "", alive: true, created: true } as T
        if (name === "pty.peek")
          return { exists: true, alive: false, data: Buffer.from(said).toString("base64"), offset: 0 } as T
        return {} as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["claude"], firstMessage: "line one\nline two" },
      { snapshot: psWith("/bin/zsh") },
    )
    expect(result).toMatchObject({ started: true, delivered: false, reason: "Claude is not signed in" })
    expect(result.failure).toMatchObject({ cause: "signIn", engine: "Claude" })
  })

  it("delivers once when another caller wins the create race", async () => {
    const calls: Array<{ name: string; payload: unknown }> = []
    const engine = echoingPeek()
    let opened = false
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push({ name, payload })
        if (name === "pty.list") return { sessions: opened ? [session("t1::tab-1", ["claude"])] : [] } as T
        if (name === "pty.open") {
          opened = true
          return { replay: "", alive: true, created: false } as T
        }
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        return { written: true } as T
      },
    }

    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "fix it",
      {
        key: "t1::tab-1",
        command: ["/bin/zsh", "-ilc", "claude 'fix it'"],
      },
      { snapshot: psWith("claude") },
    )

    expect(calls.map((call) => call.name).filter((name) => name !== "pty.peek" && name !== "pty.list")).toEqual([
      "pty.open",
      "pty.write",
      "pty.write",
      "pty.detach",
    ])
    expect(result).toMatchObject({ started: false, delivered: true, promptEcho: "confirmed" })
  })

  it("delivers into an existing engine when the foreground gate sees the engine process", async () => {
    const calls: string[] = []
    const engine = echoingPeek()
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push(name)
        if (name === "pty.list") return { sessions: [session("t1::tab-1", ["claude"])] } as T
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        return { written: true } as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["claude"] },
      { snapshot: psWith("claude") },
    )
    expect(result).toMatchObject({ started: false, delivered: true })
    expect(calls).toContain("pty.write")
  })

  it("delivers into a surviving shell-wrapped engine tab instead of spawning", async () => {
    const calls: string[] = []
    const engine = echoingPeek()
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push(name)
        if (name === "pty.list")
          return {
            sessions: [
              session("t1::tab-1", ["/bin/zsh", "-ilc", "claude 'x'"], false),
              session("t1::tab-2", ["/bin/zsh", "-ilc", "claude '--resume' 'x'"]),
            ],
          } as T
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        return { written: true } as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["/bin/zsh", "-ilc", "claude 'go'"] },
      { snapshot: psWith("claude") },
    )
    expect(result).toMatchObject({ session: "t1::tab-2", started: false, delivered: true })
    expect(calls).not.toContain("pty.open")
  })

  it("FAILS LOUD instead of spawning when live tabs exist but none is an engine", async () => {
    const calls: string[] = []
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push(name)
        if (name === "pty.list") return { sessions: [session("t1::tab-2", ["/bin/zsh", "-il"])] } as T
        return {} as T
      },
    }
    const err = await deliverHostedPrompt(rpc, { id: "t1", engineBin: "claude" }, "/wt/t1", "go", {
      key: "t1::tab-1",
      command: ["/bin/zsh", "-ilc", "claude 'go'"],
    }).then(
      () => null,
      (e) => e,
    )
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe("NO_ENGINE_TAB")
    expect((err as ApiError).data).toMatchObject({ nextCommandArgs: ["api", "pty-list"] })
    expect(calls).not.toContain("pty.open")
    expect(calls).not.toContain("pty.write")
  })

  it("starts tab-1 beside a live shell when the call IS the task's first conversation", async () => {
    const calls: string[] = []
    const rpc = {
      request: async <T>(name: string): Promise<T> => {
        calls.push(name)
        if (name === "pty.list") return { sessions: [session("t1::tab-2", ["/bin/zsh", "-il"])] } as T
        return {} as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude", firstConversation: true },
      "/wt/t1",
      "go",
      {
        key: "t1::tab-1",
        command: ["/bin/zsh", "-ilc", "claude 'go'"],
      },
    )
    expect(result.session).toBe("t1::tab-1")
    expect(calls).toContain("pty.open")
  })

  it("bare send reaches a live non-tab-1 engine instead of refusing", async () => {
    const calls: string[] = []
    const engine = echoingPeek()
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push(name)
        if (name === "pty.list")
          return {
            sessions: [session("t1::tab-22", ["/bin/zsh", "-ilc", "export ROVE_TAB_ID='tab-22'\nclaude"])],
          } as T
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        return { written: true } as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claudecpa" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["/bin/zsh", "-ilc", "claudecpa 'go'"] },
      { snapshot: psWith("claude") },
    )
    expect(result).toMatchObject({ session: "t1::tab-22", started: false, delivered: true })
    expect(calls).not.toContain("pty.open")
  })

  it("a freeze-RESTORED corpse is respawned in place — never killed, prompt not pasted twice", async () => {
    const calls: Array<{ name: string; payload?: unknown }> = []
    let opened = false
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push({ name, payload })
        if (name === "pty.list")
          return {
            sessions: opened
              ? [session("t1::tab-1", ["claude 'go'"])]
              : [{ ...session("t1::tab-1", ["/bin/zsh", "-ilc", "claude 'x'"], false), restored: true }],
          } as T
        if (name === "pty.open") {
          opened = true
          return { replay: "b2xk", alive: true, created: false, respawned: true } as T
        }
        return {} as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["/bin/zsh", "-ilc", "claude 'go'"] },
      { snapshot: psWith("claude") },
    )
    expect(result).toMatchObject({ session: "t1::tab-1", started: true, delivered: true })
    expect(calls.map((c) => c.name)).toEqual(["pty.list", "pty.open", "pty.list", "pty.detach"])
  })

  it("still first-starts the canonical engine when only DEAD sessions remain, cwd'd at the worktree", async () => {
    const calls: Array<{ name: string; payload: unknown }> = []
    let opened = false
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push({ name, payload })
        if (name === "pty.list")
          return {
            sessions: [session("t1::tab-1", opened ? ["claude 'go'"] : ["/bin/zsh", "-ilc", "claude 'x'"], opened)],
          } as T
        if (name === "pty.open") {
          opened = true
          return { replay: "", alive: true, created: true } as T
        }
        return {} as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["/bin/zsh", "-ilc", "claude 'go'"] },
      { snapshot: psWith("claude") },
    )
    expect(result).toMatchObject({ session: "t1::tab-1", started: true, delivered: true })
    const open = calls.find((c) => c.name === "pty.open")
    expect(open?.payload).toMatchObject({ cwd: "/wt/t1" })
  })

  it("REFUSES an existing session whose engine exited into the keepAlive shell", async () => {
    const rpc = {
      request: async <T>(name: string): Promise<T> => {
        if (name === "pty.list") return { sessions: [session("t1::tab-1", ["claude"])] } as T
        throw new Error(`unexpected rpc ${name}`)
      },
    }
    const err = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["claude"] },
      { snapshot: psWith("/bin/sh") },
    ).then(
      () => null,
      (e) => e,
    )
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe("ENGINE_NOT_RUNNING")
  })
})

describe("a send that arrives while the repo init script is still running", () => {
  it("waits for the engine and delivers, instead of calling the engine exited", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "rove-init-send-"))
    const marker = worktreeInitMarkerPath(cwd)
    mkdirSync(dirname(marker), { recursive: true })
    writeFileSync(`${marker}.lock`, "")
    let lists = 0
    const writes: string[] = []
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        if (name === "pty.list") {
          if (++lists === 3) {
            writeFileSync(marker, "0")
            rmSync(`${marker}.lock`)
          }
          return { sessions: [session("t1::tab-1", ["/bin/zsh", "-ilc", "init; claude"])] } as T
        }
        if (name === "pty.peek") {
          const data = Buffer.from(`${INPUT_SCREEN}${writes.join("")}`).toString("base64")
          return { exists: true, alive: true, offset: 0, data } as T
        }
        if (name === "pty.write") {
          writes.push((payload as { data: string }).data)
          return {} as T
        }
        throw new Error(`unexpected rpc ${name}`)
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      cwd,
      "go on",
      { key: "t1::tab-1", command: ["claude"] },
      { snapshot: async () => psWith(existsSync(`${marker}.lock`) ? "bun install" : "claude")() },
    )
    expect(result).toMatchObject({ session: "t1::tab-1", started: false, delivered: true })
    expect(writes.join("")).toBe("\x1b[200~go on\x1b[201~\r")
  }, 20_000)
})

describe("deliverHostedPrompt frozen-tab disclosure", () => {
  it("names the freeze-restored tabs a fresh spawn passed over", async () => {
    const sessions: PtySessionInfo[] = [
      { ...session("t1::tab-2", ["claude"], false), restored: true },
      { ...session("t1::tab-3", ["claude"], false), restored: true },
    ]
    const engine = echoingPeek()
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        if (name === "pty.list") return { sessions } as T
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        if (name === "pty.open") {
          sessions.push(session("t1::tab-1", ["claude"]))
          return { alive: true, created: true } as T
        }
        return {} as T
      },
    }
    const result = await deliverHostedPrompt(
      rpc,
      { id: "t1", engineBin: "claude" },
      "/wt/t1",
      "go",
      { key: "t1::tab-1", command: ["zsh", "-lc", "claude 'go'"] },
      { snapshot: psWith("claude") },
    )
    expect(result.started).toBe(true)
    expect(result.frozenTabs?.map((t) => t.tab)).toEqual(["tab-2", "tab-3"])
  })
})
