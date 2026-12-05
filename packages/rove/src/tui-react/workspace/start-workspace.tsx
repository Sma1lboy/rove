/** @jsxImportSource @opentui/react */

import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { connectOrStartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process"
import { CHANNEL_NAMES } from "@sma1lboy/rove-daemon/daemon/protocol"
import { queryCellPixelSize, takePrimedCellPixelSize } from "../../tui/lib/cell-pixel-size"
import { createTerminalGraphics, installTerminalGraphics } from "../../tui/lib/terminal-graphics"
import { getDefaultPtyRegistry } from "../../tui/panes/terminal/registry"
import { bootPaneHost } from "../lib/host-boot"
import { followBundledPlugins, registerBundledPlugins } from "../pages/bundled-pages"
import { registerCorePages } from "../pages/core-pages"
import { loadPluginPages } from "../pages/load-plugin-pages"
import { registerModsPage } from "../pages/mods-pages"
import { WorkspaceRoot } from "./host"
import type { BootDialogs } from "./host-pages"
import { followRemoteActivity } from "./row-status-sync"

export async function startWorkspaceHost(
  opts: BootDialogs & { readonly daemon?: Promise<RoveDaemonClient>; readonly afterFirstFrame?: () => void } = {},
): Promise<void> {
  await bootPaneHost({
    logContext: "workspace",
    providers: { kv: true, focus: true, notifications: true },
    ...(opts.afterFirstFrame ? { afterFirstFrame: opts.afterFirstFrame } : {}),
    setup: async () => {
      const [cellPixelSize, client] = await Promise.all([
        takePrimedCellPixelSize() ?? queryCellPixelSize({ stdin: process.stdin, stdout: process.stdout }),
        opts.daemon ?? connectOrStartDaemon(),
      ])
      const channels = CHANNEL_NAMES.filter((name) => name !== "state")
      const orchestrator = new RemoteOrchestrator(client, { role: "gui", cellPixelSize, channels })
      await orchestrator.init()
      process.env.ROVE_DAEMON_SOCKET_PATH = client.socketPath
      installTerminalGraphics(
        createTerminalGraphics({
          env: process.env,
          stdoutIsTTY: process.stdout.isTTY === true,
          cellPixelSize,
          write: (data) => orchestrator.writeGraphics(data),
        }),
      )
      const { MachineFeed } = await import("@sma1lboy/rove-client/machines/feed.ts")
      const { setMachineHub } = await import("./hub-singleton.ts")
      const machines = new MachineFeed(orchestrator)
      setMachineHub(machines)
      const stopRemoteStatus = followRemoteActivity(machines.liveSignal())
      registerCorePages()
      const stopModsPage = registerModsPage(orchestrator)
      registerBundledPlugins()
      const stopBundledPlugins = followBundledPlugins()
      void loadPluginPages()
      return {
        root: () => (
          <WorkspaceRoot
            orchestrator={orchestrator}
            whatsNewFrom={opts.whatsNewFrom ?? null}
            welcome={opts.welcome ?? null}
          />
        ),
        onDestroy: () => {
          stopBundledPlugins()
          stopModsPage()
          stopRemoteStatus()
          setMachineHub(null)
          machines.dispose()
          orchestrator.dispose()
          installTerminalGraphics(null)
          getDefaultPtyRegistry().detachAll()
        },
      }
    },
  })
}
