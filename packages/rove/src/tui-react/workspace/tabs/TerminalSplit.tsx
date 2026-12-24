import type { FirstPrompt } from "@sma1lboy/rove-core/engine/session/first-prompt.ts"
/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { prefixAction } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { SPLIT_STYLE_KEY, normalizeSplitStyle } from "@sma1lboy/rove-core/state/prefs/split-style.ts"
import {
  type SplitLeaf,
  type SplitNode,
  type SplitState,
  cycleLeaf,
  initialSplit,
  leaves,
  removeLeaf,
  renameLeaf,
  splitActive,
} from "@sma1lboy/rove-core/tabs/split-core.ts"
import { splitLeafNames } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import {
  type PersistedSplit,
  collapseSplit,
  isTabSplit,
  splitLeafPtyKey,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { EngineTerminalPresentation } from "@sma1lboy/rove-core/types/terminal-presentation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { defaultShell } from "../../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import { getDefaultLiveEngines } from "../../../tui/workspace/live-engine"
import {
  type SplitDivider,
  groupChrome,
  leafOnEdge,
  paneBoxProps,
  paneChrome,
} from "../../../tui/workspace/split-chrome"
import { RenameTaskDialog } from "../../component/rename-task-dialog"
import { bindByIds } from "../../context/keybindings"
import { useKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { Terminal } from "../../panes/terminal/Terminal"
import type { EngineExit, UsageLimit } from "../../panes/terminal/engine-exit-banner"
import { useDialog } from "../../ui/dialog"
import { type PaneFocus, useActiveLeaf } from "./hooks/use-active-leaf"
import { useTitleSubscriptions } from "./title-subscriptions"

type LeafCommand = readonly string[] | null

const UNSPLIT: PersistedSplit = initialSplit(null)

export function releaseSplitLeaves(tabKey: string, tree: PersistedSplit | null): void {
  if (!tree) return
  for (const leaf of leaves(tree.root)) {
    if (leaf.id !== "leaf-1") getDefaultPtyRegistry().release(splitLeafPtyKey(tabKey, leaf.id))
  }
}

export function TerminalSplit(props: {
  tabKey: string
  cwd: string
  command: readonly string[]
  initialInput?: string
  firstMessage?: FirstPrompt
  engineBin?: string
  engineVendor?: VendorId
  splitTree: PersistedSplit | null
  focusPane?: PaneFocus | null
  onSplitChange: (next: PersistedSplit | null) => void
  onExit?: (info?: { deadOnAttach?: boolean }) => void
  resetToken?: number
  focused: boolean
  onRequestFocus?: () => void
  onUserInput?: (data: string) => void
  engineTitle?: string | null
  terminalPresentation?: EngineTerminalPresentation
  engineExit?: EngineExit
  usageLimit?: UsageLimit
}): ReactNode {
  const { theme, transparentBackground } = useTheme()
  const inactiveBorder = transparentBackground ? theme.border : theme.borderSubtle
  const t = useT()
  const kv = useKV()
  const state = props.splitTree ?? UNSPLIT

  const [activeLeaf, setActiveLeaf] = useActiveLeaf(state, props.focusPane ?? null)

  const fullState = (): PersistedSplit => ({ ...state, activeLeafId: activeLeaf })

  const update = (next: SplitState<LeafCommand>): void => {
    if (next === state) return
    props.onSplitChange(collapseSplit(next))
  }

  const isSplit = isTabSplit(state)
  const splitStyle = isSplit ? normalizeSplitStyle(kv.get(SPLIT_STYLE_KEY)) : "line"
  const renderViaTree = collapseSplit(state) !== null

  function removeAndRelease(id: string): boolean {
    const cur = fullState()
    const next = removeLeaf(cur, id)
    if (next === null) return false
    if (next !== cur) {
      update(next)
      getDefaultPtyRegistry().release(splitLeafPtyKey(props.tabKey, id))
    }
    return true
  }

  function onLeafExit(id: string): void {
    if (removeAndRelease(id)) return
    releaseSplitLeaves(props.tabKey, state)
    props.onSplitChange(null)
    props.onExit?.()
  }

  const activeLeafSize = (): { cols: number; rows: number } | null =>
    getDefaultPtyRegistry().get(splitLeafPtyKey(props.tabKey, activeLeaf))?.size ?? null

  useBindings(() => ({
    enabled: props.focused,
    bindings: bindByIds({
      "workspace.split.right": () => update(splitActive(fullState(), "row", [defaultShell()], activeLeafSize())),
      "workspace.split.down": () => update(splitActive(fullState(), "column", [defaultShell()], activeLeafSize())),
      "workspace.split.focus-next": () => setActiveLeaf(cycleLeaf(fullState(), 1).activeLeafId),
    }),
  }))

  const dialog = useDialog()
  useBindings(() => ({
    enabled: props.focused && isSplit,
    bindings: bindByIds({
      "workspace.split.close": prefixAction(() => removeAndRelease(activeLeaf)),
      "workspace.split.rename": () => {
        const id = activeLeaf
        void RenameTaskDialog.show(dialog, leafNames.get(id) ?? "", {
          dialogTitle: t("terminal.split.renameTitle"),
          fieldLabel: t("terminal.split.renameField"),
          submitLabel: t("terminal.tab.renameSubmit"),
          allowEmpty: true,
        }).then((title) => {
          if (title === undefined) return
          update(renameLeaf(fullState(), id, title))
        })
      },
    }),
  }))

  const leafFocused = (id: string) => props.focused && activeLeaf === id

  const leafPtyKeys = useMemo(() => {
    const map = new Map<string, string>()
    for (const leaf of leaves(state.root)) map.set(leaf.id, splitLeafPtyKey(props.tabKey, leaf.id))
    return map
  }, [props.tabKey, state])
  const liveTitles = useTitleSubscriptions(leafPtyKeys)
  const [, redraw] = useState(0)
  useEffect(() => getDefaultLiveEngines().subscribe(() => redraw((n) => n + 1)), [])
  const liveVendors = new Map<string, VendorId>()
  for (const [id, key] of leafPtyKeys) {
    const vendor = getDefaultLiveEngines().get(key)
    if (vendor) liveVendors.set(id, vendor)
  }

  const leafNames = splitLeafNames(leaves(state.root), props.command, props.engineTitle, liveTitles, liveVendors)

  const focusedLeaf = props.focused ? activeLeaf : null

  const renderLeaf = (leaf: SplitLeaf<LeafCommand>, divider?: SplitDivider, dividerLit = false): ReactNode => {
    const focusThis = (): void => setActiveLeaf(leaf.id)
    const imeAnchorActive = activeLeaf === leaf.id
    const focused = leafFocused(leaf.id)
    const name = leafNames.get(leaf.id) ?? ""
    const chrome = paneChrome(splitStyle, divider)
    const body = (
      <>
        <Terminal
          cwd={props.cwd}
          taskId={splitLeafPtyKey(props.tabKey, leaf.id)}
          command={leaf.content ?? props.command}
          initialInput={leaf.content === null ? props.initialInput : undefined}
          firstMessage={leaf.content === null ? props.firstMessage : undefined}
          engineBin={leaf.content === null ? props.engineBin : undefined}
          engineVendor={leaf.content === null ? props.engineVendor : undefined}
          terminalPresentation={leaf.content === null ? props.terminalPresentation : undefined}
          engineExit={leaf.content === null ? props.engineExit : undefined}
          usageLimit={leaf.content === null ? props.usageLimit : undefined}
          onUserInput={leaf.content === null ? props.onUserInput : undefined}
          onExit={() => onLeafExit(leaf.id)}
          resetToken={leaf.id === "leaf-1" ? props.resetToken : undefined}
          focused={focused}
          imeAnchorActive={imeAnchorActive}
          onRequestFocus={() => {
            props.onRequestFocus?.()
            focusThis()
          }}
        />
        {isSplit && !chrome.nameOnRule ? (
          <box position="absolute" right={0} top={0} zIndex={10} backgroundColor={theme.backgroundElement}>
            <text
              fg={focused ? theme.focusAccent : theme.textMuted}
              attributes={focused ? TextAttributes.BOLD : TextAttributes.DIM}
              wrapMode="none"
            >
              {` ${name} `}
            </text>
          </box>
        ) : null}
      </>
    )
    return (
      <box
        key={leaf.id}
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        {...paneBoxProps(chrome, {
          edge: (splitStyle === "line" ? dividerLit : focused) ? theme.focusAccent : inactiveBorder,
          name,
          nameInk: focused ? theme.focusAccent : theme.textMuted,
        })}
        onMouseUp={focusThis}
      >
        {body}
      </box>
    )
  }

  const renderNode = (
    node: SplitNode<LeafCommand>,
    groupKey: string,
    divider?: SplitDivider,
    dividerLit = false,
  ): ReactNode =>
    node.kind === "leaf" ? (
      renderLeaf(node, divider, dividerLit)
    ) : (
      <box
        key={groupKey}
        flexDirection={node.orientation}
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        {...paneBoxProps(groupChrome(splitStyle, divider), { edge: dividerLit ? theme.focusAccent : inactiveBorder })}
      >
        {node.children.map((child, i) => {
          const prev = node.children[i - 1]
          const lit =
            prev !== undefined &&
            focusedLeaf !== null &&
            (leafOnEdge(prev, node.orientation, true, focusedLeaf) ||
              leafOnEdge(child, node.orientation, false, focusedLeaf))
          return renderNode(
            child,
            child.kind === "leaf" ? child.id : `${groupKey}.${i}`,
            i > 0 ? (node.orientation === "row" ? "left" : "top") : undefined,
            lit,
          )
        })}
      </box>
    )

  if (renderViaTree) {
    return (
      <box flexDirection="column" flexGrow={1} overflow="hidden">
        {renderNode(state.root, "root")}
      </box>
    )
  }
  return (
    <Terminal
      cwd={props.cwd}
      taskId={props.tabKey}
      command={props.command}
      initialInput={props.initialInput}
      firstMessage={props.firstMessage}
      engineBin={props.engineBin}
      engineVendor={props.engineVendor}
      terminalPresentation={props.terminalPresentation}
      engineExit={props.engineExit}
      usageLimit={props.usageLimit}
      onUserInput={props.onUserInput}
      onExit={props.onExit}
      resetToken={props.resetToken}
      focused={props.focused}
      imeAnchorActive={true}
      onRequestFocus={props.onRequestFocus}
    />
  )
}
