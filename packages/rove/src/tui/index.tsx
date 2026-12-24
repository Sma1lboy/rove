import { profileMark } from "@sma1lboy/rove-core/lib/node/process/render-profile.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { takeWelcome } from "../cli/onboarding/welcome.ts"
import { takeWhatsNew } from "../cli/onboarding/whats-new.ts"
import { enforceResetGate } from "../cli/reset-gate.ts"
import { primeCellPixelSize } from "./lib/cell-pixel-size.ts"
import { publishRoveTerminalTitle } from "./lib/outer-terminal-title.ts"

export async function startTui(): Promise<void> {
  profileMark("startTui")
  const whatsNewFrom = takeWhatsNew()
  const welcome = takeWelcome()

  enforceResetGate()

  publishRoveTerminalTitle()
  primeCellPixelSize({ stdin: process.stdin, stdout: process.stdout })

  const daemon = import("@sma1lboy/rove-daemon/client/daemon-process.ts").then((m) => m.connectOrStartDaemon())
  daemon.catch(() => {})
  const hostMod = await import("../tui-react/workspace/start-workspace.tsx")
  profileMark("hostImported")

  if (loadModRegistry().mods.some((entry) => entry.enabled)) {
    const { loadModEngines } = await import("@sma1lboy/rove-core/engine/routing/mod-engines.ts")
    loadModEngines()
  }

  await hostMod.startWorkspaceHost({ whatsNewFrom, welcome, daemon, afterFirstFrame: startBackgroundChecks })
}

function startBackgroundChecks(): void {
  void import("../tui-react/workspace/skill-status.ts").then((m) => m.startSkillStatus())
  void import("../tui-react/lib/lazy-page.tsx").then((m) => m.preloadLazyPages())
  void import("@sma1lboy/rove-api/cli/hook-cmd.ts")
    .then((m) => m.ensureGlobalRoveHooks({ quiet: true, atLaunch: true }))
    .then((notices) => {
      if (notices.length > 0) process.once("exit", () => process.stderr.write(`\n${notices.join("\n")}\n`))
    })
}
