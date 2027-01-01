import { CRUSH_HOOK_EVENT_MAP } from "@sma1lboy/rove-core/engine/adapters/crush-local/hook-adapter.ts"
import { DEVIN_HOOK_EVENT_MAP } from "@sma1lboy/rove-core/engine/adapters/devin-local/hook-adapter.ts"
import { CONTRIB_ENGINES, CONTRIB_ENGINE_IDS } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import { engineResumeArgv, withPinnedSessionId } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { mergeFlatHooks } from "@sma1lboy/rove-core/engine/hooks/flat-hooks.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import { describe, expect, it } from "vitest"
import { hookLine } from "./hook-line.ts"

const CRUSH_FORMAT = { vendor: "crush", eventMap: CRUSH_HOOK_EVENT_MAP, unversioned: true }

describe("contrib engine catalog", () => {
  it("no contrib id shadows a built-in", () => {
    expect(CONTRIB_ENGINE_IDS.filter((id) => isBuiltinVendor(id))).toEqual([])
  })

  it("resolves through engineEntry with catalog identity + manifest", () => {
    const maki = engineEntry("maki")
    expect(maki.builtin).toBe(false)
    expect(maki.displayName).toBe("Maki")
    expect(maki.defaultCommand).toEqual(["maki"])
    expect(maki.screenManifest).toBeDefined()
    expect(maki.createHookAdapter().supportsHooks()).toBe(false)
    expect(maki.createTurnDetector().supportsCompletionMarkers()).toBe(false)
  })

  const PASTE_DELIVERY = ["opencode", "kilo", "crush", "amp"]
  it("the opencode family declares paste delivery; the rest keep the argv default", () => {
    const declared = CONTRIB_ENGINE_IDS.filter((id) => engineEntry(id).firstMessageDelivery !== undefined)
    expect(declared.sort()).toEqual([...PASTE_DELIVERY].sort())
    expect(PASTE_DELIVERY.map((id) => engineEntry(id).firstMessageDelivery)).toEqual(PASTE_DELIVERY.map(() => "paste"))
  })

  it("antigravity's first message rides -i", () => {
    expect(engineEntry("antigravity").firstMessageArgv?.(["agy"], "hi")).toEqual(["agy", "-i", "hi"])
  })

  it("qoder starts interactive with -i, and takes a model, an effort, a resume and a fork", () => {
    const qoder = engineEntry("qodercli")
    expect(qoder.firstMessageArgv?.(["qodercli"], "hi")).toEqual(["qodercli", "-i", "hi"])
    expect(qoder.modelArgv?.(["qodercli"], "performance")).toEqual(["qodercli", "--model", "performance"])
    expect(qoder.effortArgv?.(["qodercli"], "high")).toEqual(["qodercli", "--reasoning-effort", "high"])
    expect(qoder.sessionIdentity?.resumeArgv?.(["qodercli"], "s1")).toEqual(["qodercli", "--resume", "s1"])
    expect(qoder.sessionIdentity?.forkArgv?.(["qodercli"], "s1")).toEqual([
      "qodercli",
      "--resume",
      "s1",
      "--fork-session",
    ])
  })

  it("qwen starts interactive with -i and resumes by id; codebuddy takes its prompt as an argument, an effort and a fork", () => {
    const qwen = engineEntry("qwen")
    expect(qwen.firstMessageArgv?.(["qwen"], "hi")).toEqual(["qwen", "-i", "hi"])
    expect(qwen.sessionIdentity?.resumeArgv?.(["qwen"], "s1")).toEqual(["qwen", "--resume", "s1"])
    expect(qwen.createHookAdapter().globalSettingsPath()).toMatch(/[\\/]\.qwen[\\/]settings\.json$/)

    const codebuddy = engineEntry("codebuddy")
    expect(codebuddy.firstMessageArgv).toBeUndefined()
    expect(codebuddy.effortArgv?.(["codebuddy"], "high")).toEqual(["codebuddy", "--effort", "high"])
    expect(codebuddy.sessionIdentity?.forkArgv?.(["codebuddy"], "s1")).toEqual([
      "codebuddy",
      "--resume",
      "s1",
      "--fork-session",
    ])
    expect(codebuddy.createHookAdapter().globalSettingsPath()).toMatch(/[\\/]\.codebuddy[\\/]settings\.json$/)
  })

  it("droid resumes and forks by id, bypasses with --auto high, and keeps a user's own --auto level", () => {
    const droid = engineEntry("droid")
    expect(droid.sessionIdentity?.resumeArgv?.(["droid"], "s1")).toEqual(["droid", "--resume", "s1"])
    expect(droid.sessionIdentity?.forkArgv?.(["droid"], "s1")).toEqual(["droid", "--fork", "s1"])
    expect(droid.permissionBypass?.argv(["droid"])).toEqual(["droid", "--auto", "high"])
    expect(droid.permissionBypass?.present).toContain("--auto")
    expect(droid.modelArgv).toBeUndefined()
  })

  it("crush resumes with --session, keeps a user's -C, and bypasses with --yolo", () => {
    const crush = engineEntry("crush")
    expect(crush.sessionIdentity?.resumeArgv?.(["crush"], "a76413e")).toEqual(["crush", "--session", "a76413e"])
    expect(crush.sessionIdentity?.sessionControlFlags).toContain("-C")
    expect(crush.permissionBypass?.argv(["crush"])).toEqual(["crush", "--yolo"])
  })

  it("devin takes its prompt after --, a model, resumes by id, bypasses with --permission-mode dangerous and hooks the turn", () => {
    const devin = engineEntry("devin")
    expect(devin.firstMessageArgv?.(["devin"], "-v please")).toEqual(["devin", "--", "-v please"])
    expect(devin.modelArgv?.(["devin"], "opus")).toEqual(["devin", "--model", "opus"])
    expect(devin.sessionIdentity?.resumeArgv?.(["devin"], "abc12345")).toEqual(["devin", "--resume", "abc12345"])
    expect(devin.sessionIdentity?.sessionControlFlags).toEqual(
      expect.arrayContaining(["-c", "--continue", "-r", "--resume"]),
    )
    expect(devin.permissionBypass?.argv(["devin"])).toEqual(["devin", "--permission-mode", "dangerous"])
    expect(devin.permissionBypass?.present).toContain("--permission-mode")
    expect(DEVIN_HOOK_EVENT_MAP.map((e) => `${e.event}:${e.verb}`)).toEqual([
      "SessionStart:session-start",
      "UserPromptSubmit:turn-start",
      "PermissionRequest:awaiting-input",
      "Stop:turn-complete",
    ])
  })

  it("crush's hooks go into its own crush.json as flat entries, beside the user's config and hooks", () => {
    const user = { options: { debug: true }, hooks: { PreToolUse: [{ matcher: "^bash$", command: "./guard.sh" }] } }
    const doc = mergeFlatHooks(CRUSH_FORMAT, user, true, ["rove"]) as {
      options: unknown
      hooks: Record<string, { command: string }[]>
    }
    expect(doc).not.toHaveProperty("version")
    expect(doc.options).toEqual({ debug: true })
    expect(doc.hooks.PreToolUse).toEqual([{ matcher: "^bash$", command: "./guard.sh" }])
    expect(doc.hooks.TurnEnd).toEqual([
      { command: hookLine("rove hook turn-complete --engine crush --hook-version 1") },
    ])
    expect(mergeFlatHooks(CRUSH_FORMAT, doc, false, ["rove"])).toEqual({ ...user })
  })

  it("classifies crush 1.1.0's real permission dialog, running turn and resting composer", () => {
    const crush = CONTRIB_ENGINES.crush!.screenManifest
    const footer = (hint: string) => `   > Processing...\n :::\n :::\n  ▼ NORMAL   ${hint}`
    const dialog =
      "  touch b.txt\n   Allow      Allow touch for Session      Deny\n ←/→ choose • enter confirm • esc deny\n"
    expect(classifyScreen(crush, dialog + footer("esc cancel • tab focus chat • shift+tab mode"))).toBe("blocked")
    expect(classifyScreen(crush, footer("esc cancel • tab focus chat • shift+tab mode"))).toBe("working")
    expect(classifyScreen(crush, footer("tab focus chat • shift+tab mode • / or ctrl+p commands"))).toBeNull()
    expect(classifyScreen(crush, " > Find your fave\n GPT-5.4 Mini\n enter confirm • ↑/↓ choose")).toBe("blocked")
  })

  it("dcode starts interactive with -m, bypasses with --yolo, and writes its hooks to hooks.json", () => {
    const dcode = engineEntry("dcode")
    expect(dcode.firstMessageArgv?.(["dcode"], "hi")).toEqual(["dcode", "-m", "hi"])
    expect(dcode.modelArgv?.(["dcode"], "gpt-5.5")).toEqual(["dcode", "--model", "gpt-5.5"])
    expect(dcode.sessionIdentity?.resumeArgv?.(["dcode"], "t1")).toEqual(["dcode", "--resume", "t1"])
    const adapter = dcode.createHookAdapter()
    expect(adapter.globalSettingsPath()).toMatch(/[\\/]\.deepagents[\\/]hooks\.json$/)
    const m = CONTRIB_ENGINES.dcode!.screenManifest
    expect(
      classifyScreen(m, " >>> execute Requires Approval <<<\n 1. Approve (y)\n 2. Enable Auto for this thread (a)"),
    ).toBe("blocked")
    expect(classifyScreen(m, "⠋ Thinking... (3s, esc to interrupt)")).toBe("working")
  })

  it("gemini pins its session id, resumes it, passes extra directories, and keeps its hooks in ~/.gemini", () => {
    const gemini = engineEntry("gemini")
    const pinned = withPinnedSessionId(["gemini"], "gemini", () => "u0")
    expect(pinned.argv).toEqual(["gemini", "--session-id", "u0"])
    expect(withPinnedSessionId(["gemini", "-r"], "gemini").sessionId).toBeNull()
    expect(gemini.sessionIdentity?.resumeArgv?.(["gemini"], "u1")).toEqual(["gemini", "--resume", "u1"])
    expect(gemini.addDirArgv?.(["gemini"], ["/a", "/b"])).toEqual([
      "gemini",
      "--include-directories=/a",
      "--include-directories=/b",
    ])
    expect(gemini.createHookAdapter().globalSettingsPath()).toMatch(/[\\/]\.gemini[\\/]settings\.json$/)
  })

  it.each(Object.entries(CONTRIB_ENGINES))("%s's manifest declares blocked rules before working rules", (_id, spec) => {
    expect(spec.screenManifest.rules.map((r) => r.state).join(" ")).not.toMatch(/working.*blocked/)
  })

  it("vibe 3.2.4 keeps a positional prompt interactive, pins and resumes by uuid, and reads its real screens", () => {
    const vibe = engineEntry("vibe")
    expect(vibe.firstMessageArgv).toBeUndefined()
    expect(vibe.modelArgv?.(["vibe"], "devstral")).toEqual(["vibe", "--model", "devstral"])
    expect(vibe.effortArgv?.(["vibe"], "high")).toEqual(["vibe", "--thinking", "high"])
    const pinned = withPinnedSessionId(["vibe"], "vibe", () => "11111111-2222-4333-8444-555555555555")
    expect(pinned.argv).toEqual(["vibe", "--session-id", "11111111-2222-4333-8444-555555555555"])
    expect(withPinnedSessionId(["vibe", "-c"], "vibe").sessionId).toBeNull()
    expect(engineResumeArgv(["vibe"], "vibe", "s1")).toEqual(["vibe", "--resume", "s1"])

    const screen = vibe.screenManifest!
    expect(classifyScreen(screen, "  Hello\n ⢲ Generating… (1s Esc/Ctrl+C to interrupt)   ⌕ search\n>")).toBe("working")
    const approval = [
      "□ Running echo hi > /tmp/ran.txt",
      " ⠲ Running command… (0s)",
      "│ Permission for the file_system.bash tool (shell syntax requiring approval: redirection) │",
      "│   1. Allow once │",
      "│ ↑↓/jk navigate  Enter select  Esc reject │",
    ].join("\n")
    expect(classifyScreen(screen, approval)).toBe("blocked")
    expect(classifyScreen(screen, "  Hello from the mock model.\n  ⌕ search\n mock[off] · accept edits\n>")).not.toBe(
      "working",
    )
  })

  it("classifies opencode 0.6.3's real working and resting footers", () => {
    const oc = CONTRIB_ENGINES.opencode!.screenManifest
    expect(classifyScreen(oc, "Build claude-sonnet-4-20250514 (02:01 AM)working...  esc interrupt")).toBe("working")
    expect(classifyScreen(oc, "┃ >   ┃\n enter send \n opencode v0.6.3  /w tab ┃ BUILD AGENT")).toBe("idle")
    expect(classifyScreen(oc, "enter send    Generating...\nworking...  esc interrupt")).toBe("working")
  })

  it("reads the cursor login wall as blocked, not as a resting engine", () => {
    const cursor = CONTRIB_ENGINES.cursor!.screenManifest
    const wall = "                    Cursor Agent\n  v2026.04.17-787b533\n  Press any key to log in..."
    expect(classifyScreen(cursor, wall)).toBe("blocked")
    expect(classifyScreen(cursor, "Generating...   esc to cancel")).toBe("working")
  })

  it.each<[string, string, "working" | "blocked"]>([
    ["gemini", "output…\nesc to cancel", "working"],
    ["gemini", "│ Apply this change\n❯ Yes", "blocked"],
    ["opencode", "△ Permission required", "blocked"],
    ["opencode", "thinking…\nesc to interrupt", "working"],
    ["cursor", "Run this command?\nProceed (y)", "blocked"],
    ["droid", "streaming…\nEsc to stop", "working"],
    ["amp", "Waiting for approval\nRun this command?", "blocked"],
    ["amp", "╰ agent thinking ─ 3s", "working"],
    ["grok", "⠧ Waiting on subagent… 2.8s [stop]", "working"],
    ["grok", "┃  2 (○) Yes, proceed", "blocked"],
  ])("classifies a representative %s screen %j", (id, capture, expected) => {
    expect(classifyScreen(CONTRIB_ENGINES[id]!.screenManifest, capture)).toBe(expected)
  })
})
