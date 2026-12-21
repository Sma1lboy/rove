/** @jsxImportSource @opentui/react */

import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import { type ReactNode, useEffect, useState } from "react"
import { MarkdownText } from "../../component/release-notes"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"

interface Message {
  readonly from: string
  readonly at: string
  readonly text: string
  readonly images?: readonly unknown[]
}

export function ExternalMessagePane(props: {
  taskId: string
  stamp: string
  rpc: DaemonRpcClient
  focused: boolean
  fallback: ReactNode
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const [thread, setThread] = useState<{ id: string; messages: readonly Message[] } | "none" | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row's title changes when a message joins it
  useEffect(() => {
    props.rpc
      .request("inbox.message", { id: props.taskId })
      .then((reply) => {
        const r = reply as Message & { messages?: readonly Message[] }
        setThread({ id: props.taskId, messages: [...(r.messages ?? [r])].reverse() })
      })
      .catch(() => setThread("none"))
  }, [props.taskId, props.rpc, props.stamp])
  const shown = thread !== null && thread !== "none" && thread.id === props.taskId

  const toAgent = (): void => void props.rpc.request("inbox.toAgent", { id: props.taskId }).catch(() => {})
  useBindings(() => ({
    enabled: props.focused && shown,
    bindings: bindByIds({ "workspace.reopenSession": toAgent }),
  }))

  if (thread === "none") return props.fallback
  if (!shown) return <box flexGrow={1} />
  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={1} paddingRight={1} paddingTop={1}>
      <text fg={theme.primary}>{thread.messages[0]?.from}</text>
      <scrollbox flexGrow={1} paddingTop={1}>
        {thread.messages.map((message) => (
          <box key={message.at} flexDirection="column" paddingBottom={1}>
            <text fg={theme.textMuted}>{new Date(message.at).toLocaleString()}</text>
            <MarkdownText content={message.text} />
            {message.images ? <text fg={theme.textMuted}>{t("workspace.empty.externalImages")}</text> : null}
          </box>
        ))}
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
