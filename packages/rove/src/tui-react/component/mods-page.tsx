/** @jsxImportSource @opentui/react */

import { type BoxRenderable, TextAttributes, type TextRenderable } from "@opentui/core"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import {
  type ModControlRef,
  modControls,
  moveModCursor,
  resolveModCursor,
  sameModControl,
} from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import type { ModNode, ModPaneView, ModTone } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useNotifications } from "../context/notifications"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { pageCloseBindings, useBindings } from "../lib/keymap"
import { dividerRule } from "../lib/rule-divider"
import { useAccessor } from "../lib/use-accessor"
import { useTerminalSize } from "../lib/use-terminal-size"
import { FRAME } from "../ui/frame"
import { INPUT_SCROLL } from "../ui/input-scroll"

type Theme = ReturnType<typeof useTheme>["theme"]

function toneColor(tone: ModTone | undefined, theme: Theme): Theme["text"] {
  switch (tone) {
    case "info":
      return theme.info
    case "success":
      return theme.success
    case "warning":
      return theme.warning
    case "error":
      return theme.error
    case "muted":
      return theme.textMuted
    default:
      return theme.text
  }
}

function draftKey(ref: ModControlRef): string {
  return `${ref.mod}/${ref.pane}/${ref.key}`
}

interface TreeProps {
  readonly node: ModNode
  readonly pane: ModPaneView
  readonly cursor: ModControlRef | null
  readonly focused: boolean
  readonly theme: Theme
  readonly onPress: (ref: ModControlRef) => void
  readonly onSubmit: (ref: ModControlRef, value: string) => void
  readonly onFocusControl: (ref: ModControlRef) => void
  readonly anchors: Map<string, TextRenderable>
  readonly drafts: Map<string, string>
  readonly epoch: number
}

function ModTree(props: TreeProps): ReactNode {
  const { node, theme } = props
  if (node.type === "text") {
    return (
      <text fg={toneColor(node.tone, theme)} attributes={node.bold ? TextAttributes.BOLD : undefined}>
        {node.text}
      </text>
    )
  }
  if (node.type === "input") {
    const ref = { kind: "input" as const, mod: props.pane.plugin, pane: props.pane.id, key: node.key }
    const focused = sameModControl(ref, props.cursor)
    return (
      <box flexShrink={0} flexGrow={1} minWidth={12} backgroundColor={theme.backgroundElement}>
        <input
          {...INPUT_SCROLL}
          key={`${node.value ?? ""}#${props.epoch}`}
          value={props.drafts.get(draftKey(ref)) ?? node.value ?? ""}
          placeholder={node.placeholder ?? ""}
          focused={props.focused && focused}
          onMouseUp={() => props.onFocusControl(ref)}
          onInput={(value: string) => props.drafts.set(draftKey(ref), value)}
          onSubmit={() => props.onSubmit(ref, props.drafts.get(draftKey(ref)) ?? node.value ?? "")}
        />
      </box>
    )
  }
  if (node.type === "button" || node.type === "menu") {
    const ref = { kind: node.type, mod: props.pane.plugin, pane: props.pane.id, key: node.key }
    const focused = sameModControl(ref, props.cursor)
    return (
      <text
        flexShrink={0}
        wrapMode="none"
        ref={
          node.type === "menu"
            ? (el) => {
                if (el) props.anchors.set(draftKey(ref), el)
                else props.anchors.delete(draftKey(ref))
              }
            : undefined
        }
        fg={toneColor(node.type === "menu" ? "info" : (node.tone ?? "info"), theme)}
        attributes={focused ? TextAttributes.BOLD | TextAttributes.UNDERLINE : TextAttributes.BOLD}
        onMouseUp={(e: { stopPropagation(): void }) => {
          e.stopPropagation()
          props.onPress(ref)
        }}
      >
        {`[ ${node.label}${node.type === "menu" ? " ▾" : ""} ]`}
      </text>
    )
  }
  return (
    <box
      flexDirection={node.direction ?? "column"}
      {...(node.direction === "row"
        ? { flexWrap: "wrap" as const, alignItems: "flex-start" as const, columnGap: node.gap ?? 0, rowGap: 0 }
        : { gap: Math.floor((node.gap ?? 0) / 2) })}
      paddingX={node.padding ?? 0}
      paddingY={Math.floor((node.padding ?? 0) / 2)}
      {...(node.grow ? { flexGrow: 1, flexBasis: 0, flexShrink: 1, minWidth: 0 } : { flexShrink: 0 })}
      {...(node.tint ? { backgroundColor: theme.backgroundElement } : {})}
      {...(node.border ? { ...FRAME, borderColor: theme.border } : {})}
    >
      {node.children.map((child, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <ModTree key={i} {...props} node={child} />
      ))}
    </box>
  )
}

export function ModsPage(props: {
  orchestrator: RemoteOrchestrator
  focused: boolean
  onClose: () => void
  mod: string
}) {
  const { theme } = useTheme()
  const t = useT()
  const dims = useTerminalSize()
  const notif = useNotifications()
  const panes = useAccessor(props.orchestrator.modPanesSignal()).filter((pane) => pane.plugin === props.mod)
  const controls = modControls(panes)
  const [rawCursor, setCursor] = useState<ModControlRef | null>(null)
  const cursor = resolveModCursor(controls, rawCursor)
  const drafts = useRef(new Map<string, string>()).current
  const [epoch, setEpoch] = useState(0)

  const root = useRef<BoxRenderable>(null)
  const anchors = useRef(new Map<string, TextRenderable>()).current
  const [opened, setOpened] = useState<ModControlRef | null>(null)
  const menu = props.focused && sameModControl(cursor, opened) ? cursor?.menu : undefined
  const anchor = cursor && anchors.get(draftKey(cursor))
  useEffect(() => {
    if (!menu) setOpened(null)
  }, [menu])

  const report = (ref: ModControlRef, sent: Promise<unknown>): void => {
    sent
      .then((res) => {
        const reason =
          (res as { ok?: boolean; reason?: string } | undefined)?.ok === false
            ? (res as { reason?: string }).reason
            : null
        if (reason)
          notif.notify({
            kind: "error",
            taskId: "",
            tabId: "",
            title: t("mods.pressFailed", { mod: ref.mod, reason }),
          })
      })
      .catch((err: unknown) =>
        notif.notify({
          kind: "error",
          taskId: "",
          tabId: "",
          title: t("mods.pressFailed", { mod: ref.mod, reason: String(err) }),
        }),
      )
  }

  const press = (ref: ModControlRef): void => {
    setCursor(ref)
    if (ref.kind === "menu") {
      setOpened(ref)
      return
    }
    report(ref, props.orchestrator.pressMod(ref.mod, ref.pane, ref.key))
  }

  const submit = (ref: ModControlRef, value: string): void => {
    setCursor(ref)
    drafts.delete(draftKey(ref))
    setEpoch((n) => n + 1)
    report(ref, props.orchestrator.submitMod(ref.mod, ref.pane, ref.key, value))
  }

  const inField = cursor?.kind === "input"

  useBindings(() => ({
    enabled: props.focused && !menu,
    bindings: [
      ...(inField ? [{ key: "escape", cmd: props.onClose }] : pageCloseBindings(props.onClose)),
      { key: "down", cmd: () => setCursor(moveModCursor(controls, cursor, 1)) },
      { key: "tab", cmd: () => setCursor(moveModCursor(controls, cursor, 1)) },
      { key: "up", cmd: () => setCursor(moveModCursor(controls, cursor, -1)) },
      { key: "shift+tab", cmd: () => setCursor(moveModCursor(controls, cursor, -1)) },
      ...(inField ? [] : [{ key: "return", cmd: () => cursor && press(cursor) }]),
    ],
  }))

  return (
    <box ref={root} flexDirection="column" flexGrow={1} paddingTop={1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" gap={1} flexShrink={0}>
        <text attributes={TextAttributes.BOLD} fg={theme.text} wrapMode="none" flexShrink={0}>
          {panes[0]?.name ?? t("mods.title")}
        </text>
        <text fg={theme.borderSubtle} wrapMode="none" flexBasis={0} flexGrow={1} flexShrink={1}>
          {dividerRule(dims.width)}
        </text>
        <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
          {t("mods.keys")}
        </text>
      </box>
      {panes.length === 0 ? (
        <box flexDirection="column" paddingTop={1}>
          <text fg={theme.text}>{t("mods.empty")}</text>
          <text fg={theme.textMuted}>{t("mods.emptyHint")}</text>
        </box>
      ) : (
        <scrollbox flexGrow={1} paddingTop={1}>
          {panes.map((pane) => (
            <box
              key={`${pane.plugin}/${pane.id}`}
              flexDirection="column"
              flexShrink={0}
              marginBottom={1}
              paddingLeft={1}
              paddingRight={1}
              {...FRAME}
              borderColor={theme.border}
            >
              <box flexDirection="row" gap={1} flexShrink={0}>
                <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
                  {pane.title}
                </text>
                <text fg={theme.textMuted} wrapMode="none">{`· ${pane.plugin}`}</text>
              </box>
              <ModTree
                node={pane.tree}
                pane={pane}
                cursor={cursor}
                focused={props.focused}
                theme={theme}
                onPress={press}
                onSubmit={submit}
                onFocusControl={setCursor}
                anchors={anchors}
                drafts={drafts}
                epoch={epoch}
              />
            </box>
          ))}
        </scrollbox>
      )}
      {menu && cursor && root.current && anchor && (
        <MenuOverlay
          menu={menu}
          parent={root.current}
          anchor={anchor}
          theme={theme}
          close={() => setOpened(null)}
          pick={(key, value) => {
            setOpened(null)
            report(
              cursor,
              value === undefined
                ? props.orchestrator.pressMod(cursor.mod, cursor.pane, key)
                : props.orchestrator.submitMod(cursor.mod, cursor.pane, key, value),
            )
          }}
        />
      )}
    </box>
  )
}

function MenuOverlay({
  menu,
  parent,
  anchor,
  theme,
  close,
  pick,
}: {
  menu: Extract<ModNode, { type: "menu" }>
  parent: BoxRenderable
  anchor: TextRenderable
  theme: Theme
  close: () => void
  pick: (key: string, value?: string) => void
}) {
  const rows: (typeof menu.items)[number][] = menu.other ? [...menu.items, menu.other] : [...menu.items]
  const [selected, select] = useState(() => rows.find((row) => row.checked && !row.disabled)?.key)
  const [editing, setEditing] = useState(false)
  const draft = useRef("")
  const field = editing && menu.other
  const active = rows.find((row) => row.key === selected && !row.disabled) ?? rows.find((row) => !row.disabled)
  const at = active ? rows.indexOf(active) : 0
  const move = (delta: number) => {
    for (let i = at + delta; i >= 0 && i < rows.length; i += delta) {
      const row = rows[i]
      if (row && !row.disabled) return select(row.key)
    }
  }
  const choose = (key: string) => (key === menu.other?.key ? setEditing(true) : pick(key))
  useBindings(() => ({
    bindings: [
      { key: "escape", cmd: close },
      ...(field
        ? []
        : [
            { key: "down", cmd: () => move(1) },
            { key: "up", cmd: () => move(-1) },
            {
              key: "return",
              cmd: () => {
                if (active) choose(active.key)
              },
            },
          ]),
    ],
  }))
  const y = anchor.y - parent.y
  const below = parent.height - y - 1
  const count = field ? 1 : Math.max(1, Math.min(rows.length, 10, Math.max(y, below) - 2))
  const start = Math.max(0, Math.min(rows.length - count, at - Math.floor(count / 2)))
  const width = Math.min(parent.width, Math.max(28, ...rows.map((row) => Bun.stringWidth(row.label) + 6)))
  const left = Math.max(0, Math.min(anchor.x - parent.x, parent.width - width))
  const top = Math.max(0, below >= count + 2 ? y + 1 : y - count - 2)
  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      zIndex={20}
      onMouseUp={(e) => {
        e.stopPropagation()
        close()
      }}
    >
      <box
        position="absolute"
        left={left}
        top={top}
        width={width}
        height={count + 2}
        {...FRAME}
        borderColor={theme.primary}
        backgroundColor={theme.backgroundElement}
        onMouseUp={(e) => e.stopPropagation()}
        onMouseScroll={(e) => {
          e.stopPropagation()
          if (!field && e.scroll) move(e.scroll.direction === "up" ? -1 : 1)
        }}
      >
        {field ? (
          <input
            {...INPUT_SCROLL}
            focused
            placeholder={field.placeholder ?? field.label}
            onInput={(value) => {
              draft.current = value
            }}
            onSubmit={() => pick(field.key, draft.current)}
          />
        ) : (
          rows.slice(start, start + count).map((row) => (
            <box
              key={row.key}
              height={1}
              backgroundColor={row === active ? theme.primary : theme.backgroundElement}
              onMouseUp={(e) => {
                e.stopPropagation()
                if (!row.disabled) choose(row.key)
              }}
            >
              <text
                wrapMode="none"
                fg={row.disabled ? theme.textMuted : row === active ? theme.selectedListItemText : theme.text}
              >
                {` ${row.checked ? "✓" : " "} ${row.label}`}
              </text>
            </box>
          ))
        )}
      </box>
    </box>
  )
}
