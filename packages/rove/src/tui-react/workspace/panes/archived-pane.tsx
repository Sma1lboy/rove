/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { conversationLinks, transcriptOrigin } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { taskConversations } from "@sma1lboy/rove-core/engine/history/search/task-conversations.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { type ReactNode, useEffect, useState } from "react"
import { MarkdownText } from "../../component/release-notes"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { takeTabActivation } from "../tabs/terminal-tabs-shared"

const SHOWN_MESSAGES = 200

interface Said {
  readonly role: "user" | "assistant"
  readonly text: string
}

async function readSaid(
  orchestrator: RemoteOrchestrator,
  taskId: string,
  tabId: string | undefined,
): Promise<readonly Said[]> {
  const { rpc } = orchestrator
  const tasks = orchestrator.listTasks().map((task) => transcriptOrigin(rpc, task))
  const { found } = await taskConversations(tasks, await conversationLinks(rpc, taskId), taskId)
  const shown = found.find((conversation) => conversation.tabId !== undefined && conversation.tabId === tabId)
  const conversation = shown ?? found[0]
  if (!conversation) return []
  const { reader, sessionId } = conversation
  const messages = reader.readHistoryWindow
    ? (await reader.readHistoryWindow(sessionId, { limit: SHOWN_MESSAGES })).messages
    : (await reader.readHistory(sessionId)).slice(-SHOWN_MESSAGES)
  return messages.flatMap(({ role, blocks }) => {
    const text = blocks.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n")
    return role !== "system" && text.trim() ? [{ role, text }] : []
  })
}

export function ArchivedPane(props: {
  taskId: string
  orchestrator: RemoteOrchestrator
  focused: boolean
  onUnarchive: () => void
}): ReactNode {
  const { taskId, orchestrator, onUnarchive } = props
  const { theme } = useTheme()
  const t = useT()
  const [said, setSaid] = useState<readonly Said[]>([])
  useEffect(() => {
    let current = true
    const tabId = takeTabActivation(taskId)?.tabId ?? readTabsSnapshot(taskId)?.activeId
    readSaid(orchestrator, taskId, tabId).then(
      (messages) => current && setSaid(messages),
      (err: unknown) => logClientError("archived-pane", err),
    )
    return () => {
      current = false
    }
  }, [taskId, orchestrator])
  useBindings(() => ({
    enabled: props.focused,
    bindings: bindByIds({ "workspace.reopenSession": onUnarchive }),
  }))
  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={1} paddingRight={1} paddingTop={1}>
      <scrollbox flexGrow={1} minHeight={0} stickyScroll stickyStart="bottom" focused={props.focused}>
        {said.map((message, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the conversation has ended, so positions never move
          <box key={i} flexDirection="column" paddingBottom={1}>
            <text fg={theme.textMuted}>{t(message.role === "user" ? "search.you" : "search.agent")}</text>
            <MarkdownText content={message.text} />
          </box>
        ))}
      </scrollbox>
      <text
        flexShrink={0}
        fg={theme.info}
        onMouseUp={(event) => {
          if (event.button === 0) onUnarchive()
        }}
      >
        {t("workspace.empty.archived")}
      </text>
    </box>
  )
}
