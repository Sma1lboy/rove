import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { defineConfig } from "@playwright/test"
import { ensureWebToken } from "@sma1lboy/rove-daemon/daemon/runtime/web-token.ts"
import {
  VISUAL_ENV,
  VISUAL_HOME,
  VISUAL_PTY_COMMAND,
  VISUAL_PTY_PORT,
  VISUAL_WEB_PORT,
} from "./e2e/visual-fixture.ts"

const ROVE_DIR = resolve(import.meta.dirname, "../rove")
const visual = process.env.ROVE_VISUAL === "1"
const keepWarm = visual && process.env.ROVE_VISUAL_KEEP === "1"
const webPort = visual ? VISUAL_WEB_PORT : 5173
const ptyPort = visual ? VISUAL_PTY_PORT : 5175
const devCommand = visual ? VISUAL_PTY_COMMAND : (process.env.ROVE_PTY_DEV_COMMAND ?? "bun run dev:mock")
const baseEnv = visual
  ? {
      ...VISUAL_ENV,
      ROVE_WEB_PORT: String(webPort),
      ROVE_PTY_PORT: String(ptyPort),
    }
  : mockEnv()

function mockEnv() {
  const home = join(tmpdir(), "rove-harness-mock")
  return { ...process.env, ROVE_HOME_DIR: home, VITE_ROVE_WEB_TOKEN: ensureWebToken(join(home, ".rove", "web-token")) }
}

export default defineConfig({
  testDir: "./e2e",
  globalSetup: visual ? "./e2e/visual-fixture.ts" : undefined,
  globalTeardown: "./e2e/global-teardown.ts",
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${webPort}`,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `bunx vite dev --port ${webPort} --strictPort`,
      port: webPort,
      reuseExistingServer: visual ? keepWarm : !process.env.CI,
      stdout: "pipe",
      stderr: "pipe",
      env: baseEnv,
    },
    {
      command: "node pty-server.mjs",
      port: ptyPort,
      reuseExistingServer: visual ? keepWarm : !process.env.CI,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...baseEnv,
        ROVE_PTY_PORT: String(ptyPort),
        ROVE_PTY_DEV_CWD: ROVE_DIR,
        ROVE_PTY_DEV_COMMAND: devCommand,
        ...(visual ? { ROVE_SANDBOX_HOME_DIR: VISUAL_HOME } : {}),
      },
    },
  ],
})
