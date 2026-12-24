/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { openExternally } from "@sma1lboy/rove-core/lib/node/process/open-path-external.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { spaceUrl } from "@sma1lboy/rove-core/lib/pure/space-url.ts"
import type { SpaceChannels, SpaceRequests } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { useState } from "react"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { pageCloseBindings, useBindings } from "../lib/keymap"
import { useAccessor } from "../lib/use-accessor"

export function SpacePage(props: {
  orchestrator: Pick<RemoteOrchestrator, "rawChannelSignal" | "rpc">
  focused: boolean
  onClose: () => void
  space: string
  open?: (url: string, onFail: () => void) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const told = useAccessor(props.orchestrator.rawChannelSignal("spaces")) as SpaceChannels["spaces"] | null
  const info = told?.spaces.find((one) => one.space === props.space)
  const [said, setSaid] = useState<{ readonly text: string; readonly bad: boolean } | null>(null)

  const open = async (): Promise<void> => {
    try {
      const { web } = await props.orchestrator.rpc.request<SpaceRequests["space.list"]["out"]>("space.list", {})
      if (!web) return setSaid({ text: t("mods.spaceNoWeb"), bad: true })
      const url = spaceUrl(web, props.space)
      setSaid({ text: t("mods.spaceOpened", { url }), bad: false })
      const failed = () => setSaid({ text: t("mods.spaceOpenYourself", { url }), bad: true })
      ;(props.open ?? openExternally)(url, failed)
    } catch (err) {
      setSaid({ text: t("mods.spaceFailed", { reason: errorMessage(err) }), bad: true })
    }
  }

  useBindings(() => ({
    enabled: props.focused,
    bindings: [...pageCloseBindings(props.onClose), { key: "return", cmd: () => void open() }],
  }))

  return (
    <box flexDirection="column" flexGrow={1} paddingTop={1} paddingLeft={1} paddingRight={1} gap={1}>
      <text fg={theme.text} attributes={TextAttributes.BOLD}>
        {info?.title ?? props.space}
      </text>
      <text fg={theme.textMuted} onMouseUp={() => void open()}>
        {t("mods.spaceKeys")}
      </text>
      {info?.error ? <text fg={theme.warning}>{info.error}</text> : null}
      {said ? <text fg={said.bad ? theme.warning : theme.textMuted}>{said.text}</text> : null}
    </box>
  )
}
