/** @jsxImportSource @opentui/react */
import { flushSync } from "@opentui/react"
import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { matchesHelpAction } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { markWords } from "@sma1lboy/rove-core/lib/pure/display/search-words.ts"
import { useLayoutEffect, useRef, useState } from "react"
import type { PaletteAction } from "../../keys/palette-actions"
import { useTheme } from "../context/theme"
import { tKeys, useT } from "../i18n"
import { currentPaletteActions, useBindings } from "../lib/keymap"
import { useTerminalSize } from "../lib/use-terminal-size"
import { type DialogContext, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogBody } from "../ui/dialog-body"
import { INPUT_SCROLL } from "../ui/input-scroll"
import { PickerItem } from "./new-task-dialog/picker-list"
import { type PaletteSearch, useMatchingTasks, useSaid } from "./palette-search"

type Entry =
  | {
      readonly kind: "command"
      readonly key: string
      readonly name: string
      readonly chord: string
      readonly action: PaletteAction
    }
  | { readonly kind: "task"; readonly key: string; readonly name: string; readonly taskId: string }
  | {
      readonly kind: "said"
      readonly key: string
      readonly name: string
      readonly taskId: string
      readonly tabId?: string
      readonly earlier: boolean
      readonly machine?: string
      readonly hit: object
      readonly role: "user" | "assistant"
      readonly at: string
      readonly snippet: string
      readonly from?: string
    }

export type PaletteExtra = { readonly id: string; readonly name: string; readonly run: () => void }

export function CommandPalette({
  actions,
  search,
  extras = [],
}: { actions: readonly PaletteAction[]; search?: PaletteSearch; extras?: readonly PaletteExtra[] }) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const dimensions = useTerminalSize()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const prefix = currentPrefixConfiguration().key
  const commands: Entry[] = [
    ...actions.map((action) => ({
      kind: "command" as const,
      key: `c:${action.id}`,
      action,
      name: tKeys("desc", action.id),
      chord: action.prefix
        ? `${prefix ? formatChord(prefix) : ""} + ${formatChord(action.key)}`
        : formatChord(action.key),
    })),
    ...extras.map((extra) => ({
      kind: "command" as const,
      key: `x:${extra.id}`,
      action: {
        id: extra.id,
        key: "",
        prefix: false,
        run: () => {
          extra.run()
          return true
        },
      },
      name: extra.name,
      chord: "",
    })),
  ].filter((row) =>
    matchesHelpAction(query, row.name, row.action.prefix ? `${prefix} + ${row.action.key}` : row.action.key),
  )
  const tasks: Entry[] = useMatchingTasks(search, query).map((task) => ({
    kind: "task",
    key: `t:${task.id}`,
    name: task.archived ? t("tasks.archivedHit", { title: task.title }) : task.title,
    taskId: task.id,
  }))
  const said = useSaid(search, query)
  const hits: Entry[] =
    said.kind === "done"
      ? said.result.matches.map((hit, i) => ({
          kind: "said",
          key: `s:${hit.taskId}:${hit.at}:${i}`,
          name: hit.title,
          taskId: hit.taskId,
          ...(hit.tabId ? { tabId: hit.tabId } : {}),
          earlier: hit.sessionId !== undefined,
          ...(hit.machine ? { machine: hit.machine } : {}),
          hit,
          role: hit.role,
          at: hit.at,
          snippet: hit.snippet,
          from: hit.from,
        }))
      : []
  const rows = [...commands, ...tasks, ...hits]
  const extra = tasks.length > 0 || said.kind !== "idle"
  const visibleCount = Math.max(1, Math.min(10, dimensions.height - 10 - (extra ? 6 : 0)))
  const index = Math.min(selected, Math.max(0, rows.length - 1))
  const under = useRef<Entry | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only new results move rows under the cursor
  useLayoutEffect(() => {
    const was = under.current
    const now = was?.kind === "said" ? rows.findIndex((row) => row.kind === "said" && row.hit === was.hit) : -1
    if (now >= 0) setSelected(now)
  }, [said])
  useLayoutEffect(() => {
    under.current = rows[index]
  })
  const missed = said.kind === "done" ? (said.result.notSearched ?? []) : []
  const run = (row: Entry) => {
    flushSync(() => dialog.clear({ refocus: false }))
    if (row.kind === "command") {
      if (!row.action.run()) dialog.replace(() => <text fg={theme.warning}>{t("help.unavailable")}</text>)
    } else {
      search?.openTask(row.taskId, row.kind === "said" ? row.tabId : undefined)
    }
  }
  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => setSelected(Math.max(0, index - 1)) },
      { key: "down", cmd: () => setSelected(Math.min(rows.length - 1, index + 1)) },
      {
        key: "return",
        cmd: () => {
          const row = rows[index]
          if (row) run(row)
        },
      },
    ],
  }))
  const start = Math.max(0, index - visibleCount + 1)
  const now = Date.now()
  const head = (at: number, row: Entry) => {
    if (!extra || (at > 0 && rows[at - 1]?.kind === row.kind)) return null
    const label = { command: "search.commands", task: "search.tasks", said: "search.inConversations" } as const
    return <text fg={theme.textMuted}>{t(label[row.kind])}</text>
  }
  return (
    <box paddingLeft={padX} paddingRight={padX} paddingBottom={1} flexShrink={1} overflow="hidden">
      <text fg={theme.accent} flexShrink={0} marginBottom={1}>
        {t("help.palette")}
      </text>
      <input
        flexShrink={0}
        {...INPUT_SCROLL}
        focused
        value={query}
        placeholder={t("help.search")}
        onInput={(value: string) => {
          setQuery(value)
          setSelected(0)
        }}
      />
      <DialogBody>
        <box flexShrink={0}>
          {rows.length === 0 && said.kind === "idle" ? (
            <text fg={theme.textMuted}>{t("help.noResults")}</text>
          ) : (
            rows.slice(start, start + visibleCount).map((row, offset) => {
              const at = start + offset
              const picked = at === index
              return (
                <PickerItem key={row.key} focused={picked}>
                  {head(at, row)}
                  <box
                    flexDirection="column"
                    backgroundColor={picked ? theme.backgroundElement : undefined}
                    onMouseUp={() => run(row)}
                  >
                    <box flexDirection="row" gap={2}>
                      <text
                        fg={theme.text}
                        flexGrow={1}
                        flexBasis={0}
                        flexShrink={1}
                        wrapMode="none"
                        truncate
                      >{`${picked ? "› " : "  "}${row.name}`}</text>
                      {row.kind === "command" && (
                        <text fg={theme.primary} flexShrink={0}>
                          {row.chord}
                        </text>
                      )}
                      {row.kind === "said" && (
                        <text fg={theme.textMuted} flexShrink={0}>
                          {`${row.machine ? `${row.machine} · ` : ""}${row.earlier ? `${t("search.earlier")} · ` : ""}${row.from || t(row.from === "" ? "search.guest" : row.role === "user" ? "search.you" : "search.agent")} · ${relativeAge(Date.parse(row.at), now)}`}
                        </text>
                      )}
                    </box>
                    {row.kind === "said" && (
                      <text fg={theme.textMuted}>
                        {"  "}
                        {markWords(row.snippet, query).map((part, i) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
                          <span key={i} fg={i % 2 === 1 ? theme.accent : theme.textMuted}>
                            {part}
                          </span>
                        ))}
                      </text>
                    )}
                  </box>
                </PickerItem>
              )
            })
          )}
          {said.kind !== "idle" && hits.length === 0 && (
            <box flexDirection="column">
              <text fg={theme.textMuted}>{t("search.inConversations")}</text>
              {said.kind === "searching" && <text fg={theme.textMuted}>{t("search.searching")}</text>}
              {said.kind === "failed" && <text fg={theme.error}>{t("search.failed", { reason: said.reason })}</text>}
              {said.kind === "done" && !said.waiting && (
                <text fg={theme.textMuted}>{t("search.none", { query: said.result.query })}</text>
              )}
            </box>
          )}
          {said.kind === "done" && said.waiting && <text fg={theme.textMuted}>{t("search.searching")}</text>}
          {said.kind === "done" && said.result.truncated && <text fg={theme.textMuted}>{t("search.truncated")}</text>}
          {said.kind === "done" && said.result.skipped.length > 0 && (
            <text fg={theme.textMuted}>{t("search.skipped", { count: said.result.skipped.length })}</text>
          )}
          {missed.length > 0 && (
            <text fg={theme.textMuted}>
              {t("search.notSearched", {
                machines: missed
                  .map(({ machine, reason }) =>
                    t(reason === "too-old" ? "search.tooOld" : "search.noAnswer", { machine }),
                  )
                  .join(", "),
              })}
            </text>
          )}
        </box>
      </DialogBody>
      <text fg={theme.textMuted} flexShrink={0}>
        {t("help.run")}
      </text>
    </box>
  )
}

CommandPalette.show = (dialog: DialogContext, search?: PaletteSearch, extras?: readonly PaletteExtra[]): void => {
  const actions = currentPaletteActions()
  dialog.replace(() => <CommandPalette actions={actions} extras={extras} {...(search ? { search } : {})} />)
}
