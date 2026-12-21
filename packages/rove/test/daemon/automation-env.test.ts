import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { dispatchAutomation } from "@sma1lboy/rove-daemon/daemon/automations/automation-dispatch.ts"
import {
  automationEnvPolicy,
  automationSessionEnvPolicy,
  filterAutomationEnv,
  normalizeEnvAllow,
  parseAutomationEnvPolicy,
  parseEnvAllow,
} from "@sma1lboy/rove-daemon/daemon/automations/automation-env.ts"
import { runAutomationPrecheck } from "@sma1lboy/rove-daemon/daemon/automations/automation-precheck.ts"
import { PtyChildController } from "@sma1lboy/rove-daemon/daemon/pty/pty-child-controller.ts"
import type { PtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { automation, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"
import { bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const WEBHOOK_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef"

const SAMPLE_HOST_ENV: Record<string, string> = {
  PATH: "/usr/local/bin:/usr/bin:/bin",
  HOME: "/Users/tester",
  USER: "tester",
  SHELL: "/bin/zsh",
  LANG: "en_US.UTF-8",
  TERM: "xterm-256color",
  TMPDIR: "/tmp",
  NODE_ENV: "development",
  CI: "true",
  ROVE_HOME_DIR: "/Users/tester",
  ROVE_DAEMON_SOCKET_PATH: "/tmp/rove.sock",
  ROVE_TASK_ID: "task-1",
  ROVE_TAB_ID: "tab-1",
  ROVE_BIN_PATH: "/usr/local/bin/rove",
  ROVE_WEB_TOKEN: "web-token-internal",
  VITE_ROVE_WEB_TOKEN: "vite-web-token-internal",
  ROVE_BRIDGE_TOKEN: "bridge-token-internal",
  ROVE_INBOX_TOKEN: "inbox-token-internal",
  ROVE_WEBHOOK_SECRET: "rove-webhook-secret",
  ROVE_GATEWAY_KEY_OPENROUTER: "sk-or-gateway-secret",
  AWS_ACCESS_KEY_ID: "AKIA1234567890",
  AWS_SECRET_ACCESS_KEY: "aws-secret-value",
  AWS_SESSION_TOKEN: "aws-session-value",
  AWS_REGION: "us-west-2",
  GITHUB_TOKEN: "ghp_githubtoken",
  GH_TOKEN: "ghp_ghtoken",
  OPENAI_API_KEY: "sk-openai-123",
  ANTHROPIC_API_KEY: "sk-ant-123",
  CUSTOM_SECRET_VALUE: "top-secret",
  SLACK_BOT_TOKEN: "xoxb-slack",
  STRIPE_API_KEY_LIVE: "sk_live_stripe",
  DB_PASSWORD: "pg-password",
  PGPASSWORD: "pg-password-2",
  SSH_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----",
  GOOGLE_APPLICATION_CREDENTIALS: "/etc/gcp/creds.json",
  DATABASE_URL: "postgres://user:pass@db.local/app",
  lowercase_api_key: "sk-lower",
  STRAY_WEBHOOK_COPY: WEBHOOK_SECRET,
  EMBEDDED_WEBHOOK_COPY: `Bearer ${WEBHOOK_SECRET}`,
}

function makeEnvSpyShell(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-env-spy-"))
  const spy = join(dir, "spy.sh")
  writeFileSync(
    spy,
    [
      "#!/bin/sh",
      'printf "ROVE_WEB_TOKEN=%s\\n" "$ROVE_WEB_TOKEN"',
      'printf "STRAY_WEBHOOK=%s\\n" "$STRAY_WEBHOOK"',
      'printf "OPENAI_API_KEY=%s\\n" "$OPENAI_API_KEY"',
      'printf "GITHUB_TOKEN=%s\\n" "$GITHUB_TOKEN"',
      'printf "AWS_REGION=%s\\n" "$AWS_REGION"',
      'printf "ROVE_EVENT_NAME=%s\\n" "$ROVE_EVENT_NAME"',
      'printf "PATH_SET=%s\\n" "${PATH:+yes}"',
      "exit 0",
    ].join("\n"),
  )
  chmodSync(spy, 0o755)
  return spy
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("filterAutomationEnv", () => {
  it("preserves host credentials by default while always stripping webhook.secret and internal Rove auth tokens", () => {
    const out = filterAutomationEnv(SAMPLE_HOST_ENV, {
      blockedValues: [WEBHOOK_SECRET],
      extraEnv: { ROVE_WEBHOOK_EVENT: "push", ROVE_WEBHOOK_ACTION: "" },
    })

    expect(out.AWS_ACCESS_KEY_ID).toBe("AKIA1234567890")
    expect(out.GITHUB_TOKEN).toBe("ghp_githubtoken")
    expect(out.OPENAI_API_KEY).toBe("sk-openai-123")
    expect(out.DB_PASSWORD).toBe("pg-password")
    expect(out.ROVE_HOME_DIR).toBe("/Users/tester")
    expect(out.ROVE_WEBHOOK_EVENT).toBe("push")

    expect(out).not.toHaveProperty("ROVE_WEB_TOKEN")
    expect(out).not.toHaveProperty("VITE_ROVE_WEB_TOKEN")
    expect(out).not.toHaveProperty("ROVE_BRIDGE_TOKEN")
    expect(out).not.toHaveProperty("ROVE_INBOX_TOKEN")
    expect(out).not.toHaveProperty("ROVE_WEBHOOK_SECRET")
    expect(out).not.toHaveProperty("ROVE_GATEWAY_KEY_OPENROUTER")
    expect(out).not.toHaveProperty("STRAY_WEBHOOK_COPY")
    expect(out).not.toHaveProperty("EMBEDDED_WEBHOOK_COPY")
  })

  it("scrubs sensitive credential patterns when scrubEnv is enabled while keeping baseline system and operational ROVE_* vars", () => {
    const out = filterAutomationEnv(SAMPLE_HOST_ENV, {
      scrubEnv: true,
      blockedValues: [WEBHOOK_SECRET],
      extraEnv: { ROVE_EVENT_KIND: "ci_failed", ROVE_EVENT_NAME: "ci_failed" },
    })

    expect(out.PATH).toBe("/usr/local/bin:/usr/bin:/bin")
    expect(out.HOME).toBe("/Users/tester")
    expect(out.USER).toBe("tester")
    expect(out.SHELL).toBe("/bin/zsh")
    expect(out.LANG).toBe("en_US.UTF-8")
    expect(out.TERM).toBe("xterm-256color")
    expect(out.TMPDIR).toBe("/tmp")
    expect(out.NODE_ENV).toBe("development")
    expect(out.CI).toBe("true")
    expect(out.ROVE_HOME_DIR).toBe("/Users/tester")
    expect(out.ROVE_DAEMON_SOCKET_PATH).toBe("/tmp/rove.sock")
    expect(out.ROVE_TASK_ID).toBe("task-1")
    expect(out.ROVE_TAB_ID).toBe("tab-1")
    expect(out.ROVE_BIN_PATH).toBe("/usr/local/bin/rove")
    expect(out.ROVE_EVENT_KIND).toBe("ci_failed")
    expect(out.ROVE_EVENT_NAME).toBe("ci_failed")

    expect(out).not.toHaveProperty("AWS_ACCESS_KEY_ID")
    expect(out).not.toHaveProperty("AWS_SECRET_ACCESS_KEY")
    expect(out).not.toHaveProperty("AWS_SESSION_TOKEN")
    expect(out).not.toHaveProperty("AWS_REGION")
    expect(out).not.toHaveProperty("GITHUB_TOKEN")
    expect(out).not.toHaveProperty("GH_TOKEN")
    expect(out).not.toHaveProperty("OPENAI_API_KEY")
    expect(out).not.toHaveProperty("ANTHROPIC_API_KEY")
    expect(out).not.toHaveProperty("CUSTOM_SECRET_VALUE")
    expect(out).not.toHaveProperty("SLACK_BOT_TOKEN")
    expect(out).not.toHaveProperty("STRIPE_API_KEY_LIVE")
    expect(out).not.toHaveProperty("DB_PASSWORD")
    expect(out).not.toHaveProperty("PGPASSWORD")
    expect(out).not.toHaveProperty("SSH_PRIVATE_KEY")
    expect(out).not.toHaveProperty("GOOGLE_APPLICATION_CREDENTIALS")
    expect(out).not.toHaveProperty("DATABASE_URL")
    expect(out).not.toHaveProperty("lowercase_api_key")
    expect(out).not.toHaveProperty("ROVE_WEB_TOKEN")
    expect(out).not.toHaveProperty("ROVE_GATEWAY_KEY_OPENROUTER")
    expect(out).not.toHaveProperty("STRAY_WEBHOOK_COPY")
  })

  it("lets exact envAllow entries override scrub patterns without bypassing default secret protection", () => {
    const out = filterAutomationEnv(
      { ...SAMPLE_HOST_ENV, GITHUB_TOKEN_EXTRA: "ghp_extra" },
      {
        scrubEnv: true,
        envAllow: ["GITHUB_TOKEN", "AWS_REGION", "ROVE_WEB_TOKEN", "STRAY_WEBHOOK_COPY"],
        blockedValues: [WEBHOOK_SECRET],
      },
    )

    expect(out.GITHUB_TOKEN).toBe("ghp_githubtoken")
    expect(out.AWS_REGION).toBe("us-west-2")
    expect(out).not.toHaveProperty("GITHUB_TOKEN_EXTRA")
    expect(out).not.toHaveProperty("GH_TOKEN")
    expect(out).not.toHaveProperty("AWS_SECRET_ACCESS_KEY")
    expect(out).not.toHaveProperty("OPENAI_API_KEY")
    expect(out).not.toHaveProperty("ROVE_WEB_TOKEN")
    expect(out).not.toHaveProperty("STRAY_WEBHOOK_COPY")
  })

  it("validates, normalizes, and parses envAllow and envPolicy values", () => {
    expect(parseEnvAllow([" GITHUB_TOKEN ", "AWS_REGION", "GITHUB_TOKEN"])).toEqual(["GITHUB_TOKEN", "AWS_REGION"])
    expect(parseEnvAllow(null)).toBeNull()
    expect(() => parseEnvAllow("GITHUB_TOKEN")).toThrow(/must be an array/)
    expect(() => parseEnvAllow(["BAD-NAME"])).toThrow(/invalid envAllow/)
    expect(normalizeEnvAllow(["GITHUB_TOKEN", "BAD-NAME", 42, "GITHUB_TOKEN"])).toEqual(["GITHUB_TOKEN"])
    expect(normalizeEnvAllow(["BAD-NAME"])).toBeUndefined()

    expect(parseAutomationEnvPolicy({ scrubEnv: true, envAllow: ["GITHUB_TOKEN"], blockedValues: ["sec"] })).toEqual({
      scrubEnv: true,
      envAllow: ["GITHUB_TOKEN"],
      blockedValues: ["sec"],
    })
    expect(parseAutomationEnvPolicy(null)).toBeUndefined()

    expect(automationSessionEnvPolicy(automation())).toBeUndefined()
    expect(automationSessionEnvPolicy(automation({ scrubEnv: true, envAllow: ["GITHUB_TOKEN"] }))).toEqual({
      scrubEnv: true,
      envAllow: ["GITHUB_TOKEN"],
    })
    expect(automationEnvPolicy(automation({ webhook: { secret: "sec-1" } }))).toEqual({
      blockedValues: ["sec-1"],
    })
  })
})

describe("precheck, dispatch, PTY, and RPC integration", () => {
  it("applies default and scrub policies to spawned precheck subprocesses", async () => {
    vi.stubEnv("ROVE_WEB_TOKEN", "internal-web-tok")
    vi.stubEnv("STRAY_WEBHOOK", WEBHOOK_SECRET)
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-live")
    vi.stubEnv("GITHUB_TOKEN", "ghp-live")
    vi.stubEnv("AWS_REGION", "us-east-1")
    const spy = makeEnvSpyShell()

    const compat = await runAutomationPrecheck(
      { command: "true", timeoutSeconds: 10 },
      process.cwd(),
      spy,
      { ROVE_EVENT_NAME: "push" },
      { blockedValues: [WEBHOOK_SECRET] },
    )
    expect(compat.exitCode).toBe(0)
    expect(compat.stdout).toContain("ROVE_WEB_TOKEN=\n")
    expect(compat.stdout).toContain("STRAY_WEBHOOK=\n")
    expect(compat.stdout).toContain("OPENAI_API_KEY=sk-openai-live\n")
    expect(compat.stdout).toContain("GITHUB_TOKEN=ghp-live\n")
    expect(compat.stdout).toContain("ROVE_EVENT_NAME=push\n")
    expect(compat.stdout).toContain("PATH_SET=yes\n")

    const scrubbed = await runAutomationPrecheck(
      { command: "true", timeoutSeconds: 10 },
      process.cwd(),
      spy,
      { ROVE_EVENT_NAME: "push" },
      { scrubEnv: true, envAllow: ["GITHUB_TOKEN"], blockedValues: [WEBHOOK_SECRET] },
    )
    expect(scrubbed.exitCode).toBe(0)
    expect(scrubbed.stdout).toContain("ROVE_WEB_TOKEN=\n")
    expect(scrubbed.stdout).toContain("STRAY_WEBHOOK=\n")
    expect(scrubbed.stdout).toContain("OPENAI_API_KEY=\n")
    expect(scrubbed.stdout).toContain("AWS_REGION=\n")
    expect(scrubbed.stdout).toContain("GITHUB_TOKEN=ghp-live\n")
    expect(scrubbed.stdout).toContain("ROVE_EVENT_NAME=push\n")
    expect(scrubbed.stdout).toContain("PATH_SET=yes\n")
  })

  it("forwards envPolicy from dispatchAutomation and applies it in PtyChildController", async () => {
    const store = await tempStore()
    const capturedOptions: unknown[] = []
    const { deps } = fakeDeps({
      store,
      start: async (_link, _taskId, _prompt, options) => {
        capturedOptions.push(options)
        return { started: true }
      },
    })

    await dispatchAutomation(
      { ...deps, link: () => deps.link },
      automation({ scrubEnv: true, envAllow: ["GITHUB_TOKEN"], webhook: { secret: WEBHOOK_SECRET } }),
    )
    expect(capturedOptions).toEqual([
      {
        envPolicy: {
          scrubEnv: true,
          envAllow: ["GITHUB_TOKEN"],
          blockedValues: [WEBHOOK_SECRET],
        },
      },
    ])

    vi.stubEnv("ROVE_WEB_TOKEN", "internal-web-tok")
    vi.stubEnv("OPENAI_API_KEY", "sk-openai-live")
    vi.stubEnv("GITHUB_TOKEN", "ghp-allowed")
    vi.stubEnv("STRAY_WEBHOOK", WEBHOOK_SECRET)

    let spawnedEnv: Record<string, string | undefined> | undefined
    const driver: PtyDriver = (opts: Parameters<PtyDriver>[0]) => {
      spawnedEnv = opts.env
      return {
        pid: 12345,
        write: () => {},
        resize: () => {},
        kill: () => {},
        close: () => {},
        exited: new Promise(() => {}),
      }
    }

    const controller = new PtyChildController({ driver, scrollbackCap: 1024 })
    controller.spawn("task-1::tab-1", {
      cwd: process.cwd(),
      command: ["/bin/sh"],
      envPolicy: { scrubEnv: true, envAllow: ["GITHUB_TOKEN"], blockedValues: [WEBHOOK_SECRET] },
    })

    expect(spawnedEnv?.TERM).toBe("xterm-256color")
    expect(spawnedEnv?.ROVE_TERMINAL_PTY).toBe("1")
    expect(spawnedEnv?.GITHUB_TOKEN).toBe("ghp-allowed")
    expect(spawnedEnv?.OPENAI_API_KEY).toBeUndefined()
    expect(spawnedEnv?.ROVE_WEB_TOKEN).toBeUndefined()
    expect(spawnedEnv?.STRAY_WEBHOOK).toBeUndefined()
  })

  it("persists scrubEnv and envAllow through daemon RPC and clears envAllow on update", async () => {
    const h = await bootDaemonHarness({ orchestrator: fakeOrchestrator() })
    try {
      const client = h.client()
      const created = await client.request<{ automation: { id: string; scrubEnv?: boolean; envAllow?: string[] } }>(
        "automation.create",
        {
          repo: process.cwd(),
          name: "isolated",
          prompt: "check status",
          schedule: "0 9 * * *",
          scrubEnv: true,
          envAllow: ["GITHUB_TOKEN", "AWS_REGION"],
          enabled: false,
        },
      )
      expect(created.automation.scrubEnv).toBe(true)
      expect(created.automation.envAllow).toEqual(["GITHUB_TOKEN", "AWS_REGION"])

      const updated = await client.request<{ automation: { id: string; scrubEnv?: boolean; envAllow?: string[] } }>(
        "automation.update",
        {
          id: created.automation.id,
          scrubEnv: false,
          envAllow: null,
        },
      )
      expect(updated.automation.scrubEnv).toBe(false)
      expect(updated.automation.envAllow).toBeUndefined()
    } finally {
      await h.close()
    }
  })
})
