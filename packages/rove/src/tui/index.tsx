import { profileMark } from "@sma1lboy/rove-core/lib/render-profile.ts"
import { loadPluginRegistry } from "@sma1lboy/rove-daemon/plugins/registry"
import { enforceResetGate } from "../cli/reset-gate.ts"
import { takeWelcome } from "../cli/welcome.ts"
import { takeWhatsNew } from "../cli/whats-new.ts"
import { primeCellPixelSize } from "./lib/cell-pixel-size.ts"
import { publishRoveTerminalTitle } from "./lib/outer-terminal-title.ts"

export async function startTui(): Promise<void> {
  profileMark("startTui")
  const whatsNewFrom = takeWhatsNew()
  const welcome = takeWelcome()

  enforceResetGate()

  publishRoveTerminalTitle()
  primeCellPixelSize({ stdin: process.stdin, stdout: process.stdout })

  const daemon = import("@sma1lboy/rove-daemon/client/daemon-process").then((m) => m.connectOrStartDaemon())
  daemon.catch(() => {})
  const hostMod = await import("../tui-react/workspace/start-workspace.tsx")
  profileMark("hostImported")

  if (loadPluginRegistry().plugins.some((entry) => entry.enabled)) {
    const { loadPluginEngines } = await import("@sma1lboy/rove-core/engine/plugin-engines.ts")
    loadPluginEngines()
  }

  await hostMod.startWorkspaceHost({ whatsNewFrom, welcome, daemon, afterFirstFrame: startBackgroundChecks })
}

function startBackgroundChecks(): void {
  void import("../tui-react/workspace/skill-status.ts").then((m) => m.startSkillStatus())
  void import("@sma1lboy/rove-api/cli/hook-cmd.ts")
    .then((m) => m.ensureGlobalRoveHooks({ quiet: true }))
    .then((notices) => {
      // stderr is the alt screen until exit, where the old pre-boot write would have stayed visible.
      if (notices.length > 0) process.once("exit", () => process.stderr.write(`\n${notices.join("\n")}\n`))
    })
}
