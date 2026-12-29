/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { withoutEngineNotes } from "@sma1lboy/rove-core/bots/quiet.ts"
import { withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import { conversationLinks, transcriptOrigin } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { relayedVia } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import { taskConversations } from "@sma1lboy/rove-core/engine/history/search/task-conversations.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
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
  readonly from?: string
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
  const bot = runsBot(orchestrator.listTasks().find((task) => task.id === taskId)?.connector)
  return messages.flatMap(({ role, blocks }) => {
    const said = blocks
      .flatMap((block) =>
        block.type !== "text" ? [] : [bot && role === "assistant" ? withoutReactions(block.text) : block.text],
      )
      .filter(Boolean)
      .join("\n\n")
    const own = role === "user" ? withoutEngineNotes(said) : said
    const via = role === "user" ? relayedVia(own) : null
    const text = via?.text ?? own
    const from = via && "sender" in via ? (via.sender ?? "") : via ? "" : undefined
    return role !== "system" && text.trim() ? [{ role, text, from }] : []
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
  const [failed, setFailed] = useState<string | null>(null)
  const [tabId] = useState(() => takeTabActivation(taskId)?.tabId ?? readTabsSnapshot(taskId)?.activeId)
  const [attempt, setAttempt] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a TRIGGER — the effect body doesn't read it.
  useEffect(() => {
    let current = true
    readSaid(orchestrator, taskId, tabId).then(
      (messages) => {
        if (!current) return
        setFailed(null)
        setSaid(messages)
      },
      (err: unknown) => {
        logClientError("archived-pane", err)
        if (current) setFailed(err instanceof Error ? err.message : String(err))
      },
    )
    return () => {
      current = false
    }
  }, [taskId, tabId, orchestrator, attempt])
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
            <text fg={theme.textMuted}>
              {message.from ||
                t(message.from === "" ? "search.guest" : message.role === "user" ? "search.you" : "search.agent")}
            </text>
            <MarkdownText content={message.text} />
          </box>
        ))}
      </scrollbox>
      {failed !== null ? (
        <box flexShrink={0} flexDirection="column" paddingBottom={1}>
          <text fg={theme.error} wrapMode="word">
            {t("workspace.empty.archivedReadFailed", { message: failed })}
          </text>
          <text
            fg={theme.primary}
            onMouseUp={(event) => {
              if (event.button === 0) setAttempt((n) => n + 1)
            }}
          >
            {t("workspace.empty.archivedRetry")}
          </text>
        </box>
      ) : null}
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
