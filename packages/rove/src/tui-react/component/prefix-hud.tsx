/** @jsxImportSource @opentui/react */
import type { BoxRenderable } from "@opentui/core"
import { guideCategory } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { RoveKeymap, findBinding } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import {
  PREFIX_GUIDE_DELAY_MS,
  PREFIX_HUD_TTL_MS,
  prefixHudClock,
  prefixHudState,
} from "@sma1lboy/rove-client/keys/prefix-hud.ts"
import { DIRECT_GUIDE_PREFIX_ACTION_ID } from "@sma1lboy/rove-client/keys/shortcut-reveal.ts"
import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { isNarrowWidth } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import { useEffect, useRef, useState } from "react"
import { useTheme } from "../context/theme"
import { tKeys, useT } from "../i18n"
import { invokeArmedPrefixActionFromCurrentStack } from "../lib/keymap"
import { useAccessor } from "../lib/use-accessor"
import { useTerminalSize } from "../lib/use-terminal-size"
import { FRAME } from "../ui/frame"
import { useShortcutRevealPresentation } from "./shortcut-reveal"

const BOTTOM_MARGIN = 1

function actionLabel(action: string, translate: ReturnType<typeof useT>): string {
  if (action === DIRECT_GUIDE_PREFIX_ACTION_ID) return translate("help.moreCommandsPrefix")
  const binding = findBinding(action)
  if (!binding) return action
  const label = tKeys("desc", action)
  const dash = label.search(/\s—\s|——/)
  return dash > 0 ? label.slice(0, dash) : label
}

type GuideAction = { action: string; strokes: string[] }
type GuideGroup = { category: string; actions: GuideAction[] }

function groupPrefixGuideOptions(options: readonly { stroke: string; action: string }[]): GuideGroup[] {
  const order = new Map(RoveKeymap.map((binding, index) => [binding.id, index]))
  const byAction = new Map<string, GuideAction>()
  for (const option of options) {
    const current = byAction.get(option.action)
    if (current) current.strokes.push(option.stroke)
    else byAction.set(option.action, { action: option.action, strokes: [option.stroke] })
  }
  const groups = new Map<string, GuideAction[]>()
  const actions = [...byAction.values()].sort(
    (a, b) => (order.get(a.action) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.action) ?? Number.MAX_SAFE_INTEGER),
  )
  for (const action of actions) {
    const category = guideCategory(action.action)
    const rows = groups.get(category)
    if (rows) rows.push(action)
    else groups.set(category, [action])
  }
  return [...groups].map(([category, rows]) => ({ category, actions: rows }))
}

export function PrefixHud(props: { left: number; width: number }) {
  const { surfaceTheme: theme } = useTheme()
  const t = useT()
  const dims = useTerminalSize()
  const hud = useAccessor(prefixHudState)
  const guide = hud.guide
  const { activeSurface } = useShortcutRevealPresentation()
  const showPrefixGuide = guide?.kind === "prefix" && activeSurface !== null
  const showCommandGuide = guide?.kind === "direct" || showPrefixGuide
  const [, setFlushTick] = useState(0)
  const [clipped, setClipped] = useState(false)
  const viewport = useRef<BoxRenderable | null>(null)
  const content = useRef<BoxRenderable | null>(null)
  const measure = () => setClipped((content.current?.height ?? 0) > (viewport.current?.height ?? 0))

  const clock = prefixHudClock()
  const now = clock.now()
  const fresh = hud.entries.filter((entry) => now - entry.at < PREFIX_HUD_TTL_MS)

  const oldestAt = fresh[0]?.at
  useEffect(() => {
    if (oldestAt === undefined) return
    return clock.schedule(
      () => setFlushTick((tick) => tick + 1),
      Math.max(30, oldestAt + PREFIX_HUD_TTL_MS - clock.now()),
    )
  }, [oldestAt, clock])

  useEffect(() => {
    if (!showPrefixGuide || guide?.kind !== "prefix") return
    const remaining = guide.armedAt + PREFIX_GUIDE_DELAY_MS - clock.now()
    if (remaining <= 0) return
    return clock.schedule(() => setFlushTick((tick) => tick + 1), remaining)
  }, [showPrefixGuide, guide, clock])

  const lineCount = fresh.length + (showCommandGuide ? 1 : 0)
  if (lineCount === 0) return null
  const prefixKey = currentPrefixConfiguration().key ?? ""
  const showGuide =
    guide?.kind === "direct" ||
    (showPrefixGuide && guide?.kind === "prefix" && now - guide.armedAt >= PREFIX_GUIDE_DELAY_MS)
  const groups = showGuide && guide ? groupPrefixGuideOptions(guide.options) : []

  if (showGuide) {
    const narrow = dims.width < 88
    const columns = narrow ? 1 : Math.min(2, Math.max(1, groups.length))
    const guideWidth = Math.min(columns === 1 ? 60 : 108, Math.max(20, dims.width - 4))
    const groupWidth = narrow ? guideWidth - 4 : Math.max(18, Math.floor((guideWidth - 4) / columns))
    const groupKeyWidth = (group: GuideGroup): number =>
      Math.min(9, Math.max(3, ...group.actions.map((action) => displayWidth(action.strokes.join("/")))))
    const actionHeight = (group: GuideGroup, action: GuideAction): number => {
      const strokes = action.strokes.join("/")
      const keyWidth = groupKeyWidth(group)
      const labelWidth = Math.max(1, groupWidth - keyWidth - 1)
      const keyLines = Math.ceil(displayWidth(strokes) / keyWidth)
      const labelLines = Math.ceil(displayWidth(actionLabel(action.action, t)) / labelWidth)
      return Math.max(1, keyLines, labelLines)
    }
    const groupHeight = (group: GuideGroup): number =>
      1 + group.actions.reduce((sum, action) => sum + actionHeight(group, action), 0)
    const heights = groups.map(groupHeight)
    const chunkHeight = (from: number, to: number): number =>
      heights.slice(from, to).reduce((sum, h) => sum + h, 0) + Math.max(0, to - from - 1)
    const partitionBounds = (count: number): number[] => {
      let best: number[] = [groups.length]
      let bestMax = Number.POSITIVE_INFINITY
      const walk = (start: number, left: number, cuts: number[], tallest: number): void => {
        if (left === 1) {
          const max = Math.max(tallest, chunkHeight(start, groups.length))
          if (max < bestMax) {
            bestMax = max
            best = [...cuts, groups.length]
          }
          return
        }
        for (let end = start + 1; end <= groups.length - left + 1; end++) {
          walk(end, left - 1, [...cuts, end], Math.max(tallest, chunkHeight(start, end)))
        }
      }
      walk(0, Math.max(1, count), [], 0)
      return best
    }
    const bounds = partitionBounds(Math.min(columns, groups.length))
    const columnChunks: GuideGroup[][] = []
    let chunkStart = 0
    for (const bound of bounds) {
      if (bound > chunkStart) columnChunks.push(groups.slice(chunkStart, bound))
      chunkStart = bound
    }
    return (
      <box
        position="absolute"
        zIndex={2400}
        left={2}
        bottom={BOTTOM_MARGIN}
        width={guideWidth}
        maxHeight="95%"
        overflow="hidden"
        {...FRAME}
        borderColor={theme.borderActive}
        backgroundColor={theme.backgroundDialog}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="column"
      >
        <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
          <text fg={theme.primary}>
            {guide?.kind === "direct" ? t("help.directLayer") : t("help.commandLayer", { prefix: prefixKey })}
          </text>
          <text fg={theme.textMuted}>{guide?.kind === "direct" ? t("help.releaseCtrl") : t("help.escCancel")}</text>
        </box>
        <box ref={viewport} flexShrink={1} minHeight={0} overflow="hidden" onSizeChange={measure}>
          <box
            ref={content}
            flexDirection="row"
            gap={narrow ? 0 : 1}
            alignItems="flex-start"
            flexShrink={0}
            onSizeChange={measure}
          >
            {columnChunks.map((chunk) => (
              <box
                key={chunk.map((group) => group.category).join("-")}
                flexDirection="column"
                flexGrow={1}
                flexBasis={0}
              >
                {chunk.map((group, groupIndex) => (
                  <box key={group.category} flexDirection="column" marginTop={groupIndex === 0 ? 0 : 1}>
                    <text fg={theme.accent}>{tKeys("category", group.category)}</text>
                    {group.actions.map((action) => {
                      const strokes = action.strokes.join("/")
                      return (
                        <box
                          key={action.action}
                          flexDirection="row"
                          gap={1}
                          onMouseUp={(event: { stopPropagation(): void }) => {
                            event.stopPropagation()
                            if (guide?.kind !== "prefix") return
                            const stroke = action.strokes[0]
                            if (stroke) invokeArmedPrefixActionFromCurrentStack(action.action, stroke)
                          }}
                        >
                          <box width={groupKeyWidth(group)}>
                            <text fg={theme.primary} wrapMode="char">
                              {strokes}
                            </text>
                          </box>
                          <text fg={theme.text} wrapMode="word" flexGrow={1} flexShrink={1}>
                            {actionLabel(action.action, t)}
                          </text>
                        </box>
                      )
                    })}
                  </box>
                ))}
              </box>
            ))}
          </box>
        </box>
        {clipped ? (
          <text fg={theme.textMuted} flexShrink={0}>
            {t("help.overflow")}
          </text>
        ) : null}
      </box>
    )
  }

  const narrow = isNarrowWidth(dims.width)
  const width = narrow ? dims.width : props.width
  const left = narrow ? 0 : props.left
  const top = Math.max(0, dims.height - BOTTOM_MARGIN - lineCount)

  return (
    <box position="absolute" zIndex={2400} left={left} top={top} width={width} flexDirection="column">
      {fresh.map((entry) => (
        <box key={entry.id} paddingLeft={1} paddingRight={1} backgroundColor={theme.backgroundDialog}>
          <text fg={theme.textMuted} wrapMode="none">
            {truncateEndCells(
              `${entry.prefixKey ? `${entry.prefixKey} + ` : ""}${entry.stroke} → ${actionLabel(entry.action, t)}`,
              width - 2,
              charWidth,
            )}
          </text>
        </box>
      ))}
      {showCommandGuide ? (
        <box paddingLeft={1} paddingRight={1} backgroundColor={theme.backgroundDialog}>
          <text fg={theme.textMuted} wrapMode="none">
            {`${prefixKey} ⋯`}
          </text>
        </box>
      ) : null}
    </box>
  )
}
