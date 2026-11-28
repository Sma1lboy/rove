/** @jsxImportSource @opentui/react */
/**
 * A notify row of the External messages workspace, opened: what an outside agent sent through the Relay Inbox
 * (`rove inbox`), read-only. The row is a session with no engine; ⏎ starts one in it on this text.
 */

import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc"
import { type ReactNode, useEffect, useState } from "react"
import { MarkdownText } from "../component/release-notes"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"

interface Message {
  readonly from: string
  readonly at: string
  readonly text: string
}

/** `fallback`: the emptied-session pane, for a row whose text is gone. */
export function ExternalMessagePane(props: {
  taskId: string
  rpc: DaemonRpcClient
  focused: boolean
  fallback: ReactNode
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const [message, setMessage] = useState<Message | "none" | null>(null)
  useEffect(() => {
    setMessage(null)
    props.rpc
      .request("inbox.message", { id: props.taskId })
      .then((reply) => setMessage(reply as Message))
      .catch(() => setMessage("none"))
  }, [props.taskId, props.rpc])
  const shown = message !== null && message !== "none"

  // The engine tab the daemon opens replaces this pane.
  const toAgent = (): void => void props.rpc.request("inbox.toAgent", { id: props.taskId }).catch(() => {})
  useBindings(() => ({
    enabled: props.focused && shown,
    bindings: bindByIds({ "workspace.reopenSession": toAgent }),
  }))

  if (message === null) return <box flexGrow={1} />
  if (message === "none") return props.fallback
  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <text>
        <span fg={theme.primary}>{message.from}</span>
        <span fg={theme.textMuted}> {new Date(message.at).toLocaleString()}</span>
      </text>
      <scrollbox flexGrow={1} paddingTop={1}>
        <MarkdownText content={message.text} />
      </scrollbox>
      <text
        fg={theme.info}
        onMouseUp={(event) => {
          if (event.button === 0) toAgent()
        }}
      >
        {t("workspace.empty.externalToAgent")}
      </text>
    </box>
  )
}
