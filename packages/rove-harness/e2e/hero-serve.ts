
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import {
  HERO_HOME,
  HERO_PTY_PORT,
  HERO_WEB_PORT,
  ROVE_DIR,
  assertHeroIsolation,
  ensureCaptureShell,
  heroEnv,
  heroPtyCommand,
} from "./hero-env.ts"

if (!existsSync(HERO_HOME)) throw new Error(`no hero fixture at ${HERO_HOME} — run \`bun e2e/hero-fixture.ts --fresh\``)
assertHeroIsolation()
ensureCaptureShell()

const child = Bun.spawn(["bun", "run", "dev.ts"], {
  cwd: resolve(import.meta.dirname, ".."),
  stdio: ["inherit", "inherit", "inherit"],
  env: {
    ...heroEnv(),
    ROVE_WEB_PORT: String(HERO_WEB_PORT),
    ROVE_PTY_PORT: String(HERO_PTY_PORT),
    ROVE_PTY_DEV_CWD: ROVE_DIR,
    ROVE_PTY_DEV_COMMAND: heroPtyCommand(),
    ROVE_FAKE_UPDATE: "0.0.0",
    ROVE_PTY_CAST: "1",
    ...(process.platform === "win32" ? { ROVE_PTY_DEV_SHELL: "C:/Program Files/Git/bin/sh.exe", CHERE_INVOKING: "1" } : {}),
  },
})

console.error(`[hero:serve] warm on :${HERO_WEB_PORT} — film.ts take / hero-stills / hero-shot; ctrl-c to stop`)
process.on("SIGINT", () => child.kill())
process.on("SIGTERM", () => child.kill())
process.exit(await child.exited)
