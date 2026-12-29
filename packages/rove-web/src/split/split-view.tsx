import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useEffect } from "react"
import type { SplitView, TabRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { tabLabel } from "../rail/rail.ts"
import { usePrefs } from "../settings/prefs.ts"
import { registerCommands } from "../shell/commands.ts"
import { useStore } from "../store.ts"
import { streamKey } from "../terminal/term-contract.ts"
import type { EngineExit } from "../terminal/term-notice.tsx"
import { TerminalView } from "../terminal/terminal-view.tsx"
import { openMenu } from "../ui.ts"
import { SPLIT, splitAlertRing, splitAlertWash, splitLeafClass, splitName } from "../ui/shell/shell.ts"
import { readPaneEnginesOnOutput } from "./pane-engine-reads.ts"
import {
  activeLeafOf,
  activeLeaves,
  closeLeaf,
  editSplit,
  focusLeaf,
  renameLeaf,
  selectedTab,
  setActiveLeaf,
  splitLeaf,
  splitMenu,
} from "./split-actions.tsx"
import { acknowledgePaneFocus, useSplitAttention } from "./split-attention-store.ts"
import { ALERT_MARK, visiblePaneRing } from "./split-attention.ts"
import { type LeafBox, cycleLeaf, isSplit, layoutSplit, leafNames } from "./split-model.ts"

const hasTab = (model: AppModel): boolean => selectedTab(model) !== null
const splitNow = (model: AppModel): boolean => isSplit(selectedTab(model)?.tab.split)

function activePane(model: AppModel): { taskId: string; tab: TabRow; split: SplitView; leaf: string } | null {
  const at = selectedTab(model)
  const split = at?.tab.split
  return at && split ? { ...at, split, leaf: activeLeafOf(at.taskId, at.tab, split) } : null
}

registerCommands(() => [
  {
    id: "workspace.split.right",
    chords: ["ctrl+\\"],
    prefix: false,
    surface: "workspace",
    live: hasTab,
    run: (model) => {
      const at = selectedTab(model)
      if (at) splitLeaf(model, at.taskId, at.tab, "right")
    },
  },
  {
    id: "workspace.split.down",
    chords: ["ctrl+="],
    prefix: false,
    surface: "workspace",
    live: hasTab,
    run: (model) => {
      const at = selectedTab(model)
      if (at) splitLeaf(model, at.taskId, at.tab, "down")
    },
  },
  {
    id: "workspace.split.focus-next",
    chords: ["f3"],
    prefix: false,
    surface: "workspace",
    live: splitNow,
    run: (model) => {
      const at = activePane(model)
      if (at) focusLeaf(at.taskId, at.tab, at.split, cycleLeaf(at.split, at.leaf))
    },
  },
  {
    id: "workspace.split.close",
    chords: ["w"],
    prefix: true,
    surface: "workspace",
    live: splitNow,
    run: (model) => {
      const at = activePane(model)
      if (at) closeLeaf(model, at.taskId, at.tab, at.leaf)
    },
  },
  {
    id: "workspace.split.rename",
    chords: ["f2"],
    prefix: false,
    surface: "workspace",
    live: splitNow,
    run: (model) => {
      const at = activePane(model)
      if (at) renameLeaf(model, at.taskId, at.tab, at.leaf)
    },
  },
])

const WHOLE: readonly LeafBox[] = [{ id: "leaf-1", x: 0, y: 0, w: 1, h: 1, left: false, top: false }]

export function paneExit(tab: TabRow, deadSince: number | null): EngineExit | null {
  const failure = tab.exit?.failure
  const known = tab.engineAlive === false && failure !== undefined && failure.cause !== "unknown"
  if ((deadSince === null && !known) || tab.alive === false) return null
  return { code: tab.exit?.code ?? null, since: deadSince ?? 0, failure }
}

export function SplitPane({
  model,
  taskId,
  tab,
  shown = true,
  focus = true,
}: { model: AppModel; taskId: string; tab: TabRow; shown?: boolean; focus?: boolean }) {
  useLocale()
  const split = tab.split
  useStore(activeLeaves)
  const { alertFor } = useSplitAttention(model)
  const active = split ? activeLeafOf(taskId, tab, split) : "leaf-1"
  const names = split ? leafNames(split, tabLabel(tab)) : new Map<string, string>()
  const several = isSplit(split)
  const { prefs } = usePrefs()
  const liveStatus = useRow(model, taskId)?.tabStatus?.[tab.id] ?? tab.status
  const deadSince = tab.kind === "engine" && liveStatus?.reason === "dead" ? liveStatus.since : null
  useEffect(() => {
    if (deadSince !== null) void model.refreshTabsNow(taskId)
  }, [deadSince, model, taskId])
  useEffect(() => {
    if (!several) return
    return readPaneEnginesOnOutput(model.client, `${streamKey(taskId, tab.id)}::`, () => {
      void model.refreshTabsNow(taskId)
    })
  }, [several, model, taskId, tab.id])
  const engineExit = paneExit(tab, deadSince)
  const usageLimit = tab.kind === "engine" && liveStatus?.reason === "rate_limited" ? { since: liveStatus.since } : null
  const boxes = split ? layoutSplit(split.root) : WHOLE
  return (
    <div className={SPLIT}>
      {boxes.map((box) => {
        const isActive = box.id === active
        const ring = visiblePaneRing(alertFor(taskId, tab.id, box.id), isActive, boxes.length)
        return (
          <div
            key={box.id}
            data-leaf-id={box.id}
            data-pane-alert={ring?.kind}
            className={splitLeafClass(several ? prefs.splitStyle : null, {
              left: box.left,
              top: box.top,
              active: isActive,
            })}
            style={{
              left: `calc(${box.x * 100}% + var(--ml, 0px))`,
              top: `calc(${box.y * 100}% + var(--mt, 0px))`,
              width: `calc(${box.w * 100}% - var(--ml, 0px))`,
              height: `calc(${box.h * 100}% - var(--mt, 0px))`,
            }}
            onMouseDown={(e) => {
              if (split && !isActive && e.button === 0) {
                acknowledgePaneFocus(model, taskId, tab.id, box.id)
                focusLeaf(taskId, tab, split, box.id)
              }
            }}
          >
            <TerminalView
              client={model.client}
              model={model}
              engineExit={box.id === "leaf-1" ? engineExit : null}
              usageLimit={box.id === "leaf-1" ? usageLimit : null}
              engineProtocol={box.id === "leaf-1" ? (tab.engineProtocol ?? undefined) : undefined}
              composer={shown && tab.kind === "engine" && box.id === "leaf-1"}
              shown={shown}
              taskId={taskId}
              tabId={tab.id}
              leafId={box.id}
              focused={shown && focus && isActive}
              onActivate={() => {
                acknowledgePaneFocus(model, taskId, tab.id, box.id)
                if (split) setActiveLeaf(taskId, tab.id, split, box.id)
              }}
              onExit={() => {
                if (several) void editSplit(model, { taskId, tabId: tab.id, action: "close", leafId: box.id })
                else if (tab.kind !== "engine") {
                  void model.closeTab(taskId, tab.id).catch(() => {})
                }
              }}
            />
            {ring && (
              <>
                <span
                  key={`wash:${ring.kind}:${ring.flashEpoch}`}
                  className={splitAlertWash(ring.tone, prefs.splitStyle === "box")}
                  aria-hidden="true"
                />
                <span
                  key={`ring:${ring.kind}:${ring.flashEpoch}`}
                  className={splitAlertRing(ring.tone, prefs.splitStyle === "box")}
                  data-pane-alert-ring={ring.tone}
                  aria-hidden="true"
                />
              </>
            )}
            {several && (
              <span
                className={splitName(prefs.splitStyle === "rule", isActive, ring?.tone)}
                title={ring ? t(`workspace.paneAlert.${ring.kind}`) : undefined}
                onContextMenu={(e) => openMenu(e, splitMenu(model, taskId, tab, box.id))}
              >
                {ring && <Mark is={ALERT_MARK[ring.kind]} />}
                <span>{names.get(box.id)}</span>
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
