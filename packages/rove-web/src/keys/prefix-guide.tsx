import { guideCategory } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { RoveKeymap } from "@sma1lboy/rove-client/keys/keybindings-table.ts"
import {
  DIRECT_GUIDE_PREFIX_ACTION_ID,
  directGuideOptions,
  shortcutCaption,
} from "@sma1lboy/rove-client/keys/shortcut-reveal.ts"
import { type CSSProperties, type ReactNode, useEffect, useState } from "react"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import { useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { usePrefs } from "../settings/prefs.ts"
import { allCommands, appliesOn, currentSurface, reachability, specificity } from "../shell/commands.ts"
import { useStore } from "../store.ts"
import { LEAVE_MS } from "../ui.ts"
import {
  PREFIX_GUIDE,
  PREFIX_GUIDE_BODY,
  PREFIX_GUIDE_GROUP,
  PREFIX_GUIDE_HEAD,
  PREFIX_GUIDE_ROW,
  PREFIX_HUD,
  PREFIX_KEY,
  prefixHudLine,
  shortcutBadge,
} from "../ui/shell/shell.ts"
import { strokeText } from "./chord.ts"
import { actionLabel, categoryName, helpText } from "./keymap-text.ts"
import { GUIDE_DELAY_MS, HUD_TTL_MS, hud } from "./prefix-state.ts"
import { runPrefixStroke } from "./prefix.tsx"
import { prefixKey, userKeys } from "./user-keys.ts"

interface GuideOption {
  readonly stroke: string
  readonly action: string
}

function prefixOptions(model: AppModel): GuideOption[] {
  const surface = currentSurface()
  const best = new Map<string, { action: string; rank: number }>()
  for (const command of allCommands()) {
    if (!command.prefix || !appliesOn(command, surface) || command.live?.(model) === false) continue
    const rank = specificity(command, surface)
    for (const stroke of command.chords) {
      const held = best.get(stroke)
      if (!held || rank < held.rank) best.set(stroke, { action: command.id, rank })
    }
  }
  return [...best].map(([stroke, { action }]) => ({ stroke, action }))
}

interface GuideGroup {
  readonly category: string
  readonly actions: { readonly action: string; readonly strokes: string[] }[]
}

function groupOptions(options: readonly GuideOption[]): GuideGroup[] {
  const order = new Map(RoveKeymap.map((binding, index) => [binding.id, index]))
  const byAction = new Map<string, string[]>()
  for (const { stroke, action } of options) byAction.set(action, [...(byAction.get(action) ?? []), stroke])
  const groups = new Map<string, GuideGroup["actions"]>()
  const actions = [...byAction].sort(
    ([a], [b]) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER),
  )
  for (const [action, strokes] of actions) {
    const category = guideCategory(action)
    groups.set(category, [...(groups.get(category) ?? []), { action, strokes }])
  }
  return [...groups].map(([category, rows]) => ({ category, actions: rows }))
}

const labelOf = (action: string): string =>
  action === DIRECT_GUIDE_PREFIX_ACTION_ID ? helpText("moreCommandsPrefix") : actionLabel(action)

function useDeadline(deadline: number | null): void {
  const [, tick] = useState(0)
  useEffect(() => {
    if (deadline === null) return
    const id = window.setTimeout(() => tick((n) => n + 1), Math.max(30, deadline - Date.now()))
    return () => window.clearTimeout(id)
  }, [deadline])
}

export function PrefixHud({ model }: { model: AppModel }) {
  useLocale()
  const state = useStore(hud)
  useStore(userKeys)
  useStore(model.selection)
  const now = Date.now()
  const fresh = state.entries.filter((entry) => now - entry.at < HUD_TTL_MS)
  const armedAt = state.guide?.kind === "prefix" ? state.guide.armedAt : null
  const guideDue = armedAt !== null && now - armedAt < GUIDE_DELAY_MS ? armedAt + GUIDE_DELAY_MS : null
  useDeadline(guideDue ?? (fresh[0] ? fresh[0].at + HUD_TTL_MS : null))

  const showGuide = state.guide?.kind === "direct" || (armedAt !== null && guideDue === null)
  if (!showGuide && !state.guide && fresh.length === 0) return null

  if (showGuide && state.guide) {
    const direct = state.guide.kind === "direct"
    const options = direct
      ? directGuideOptions(reachability(model, currentSurface()), prefixKey(), MAC_DESKTOP ? "cmd" : "ctrl")
      : prefixOptions(model)
    return (
      <output className={`mono ${PREFIX_GUIDE}`} onMouseDown={(e) => e.preventDefault()}>
        <div className={PREFIX_GUIDE_HEAD}>
          <span className="text-primary">
            {direct ? helpText("directLayer") : helpText("commandLayer", { prefix: prefixKey() ?? "" })}
          </span>
          <span className="keys-only text-muted-foreground">
            {direct ? helpText("releaseCtrl") : helpText("escCancel")}
          </span>
        </div>
        <div className={PREFIX_GUIDE_BODY}>
          <div>
            {groupOptions(options).map((group) => (
              <div key={group.category} className={PREFIX_GUIDE_GROUP}>
                <div className="text-primary">{categoryName(group.category)}</div>
                {group.actions.map(({ action, strokes }) => (
                  <button
                    type="button"
                    key={action}
                    className={PREFIX_GUIDE_ROW}
                    disabled={direct}
                    onClick={() => strokes[0] && runPrefixStroke(model, strokes[0])}
                  >
                    <span className={PREFIX_KEY}>{strokes.map(strokeText).join("/")}</span>
                    <span>{labelOf(action)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </output>
    )
  }

  return (
    <output className={PREFIX_HUD}>
      {fresh.map((entry) => (
        <HudLine key={entry.id} at={entry.at}>
          <span className="text-primary">{prefixKey()}</span> + {entry.stroke} → {labelOf(entry.action)}
        </HudLine>
      ))}
      {armedAt !== null && (
        <div className={prefixHudLine(false)}>
          <span className="text-primary">{prefixKey()}</span> ⋯
        </div>
      )}
    </output>
  )
}

function HudLine({ at, children }: { at: number; children: ReactNode }) {
  const [mountedAt] = useState(Date.now)
  const late = mountedAt - at > LEAVE_MS
  const out = { "--hud-out": `${at + HUD_TTL_MS - LEAVE_MS - mountedAt}ms` } as CSSProperties
  return (
    <div className={prefixHudLine(late)} style={out}>
      {children}
    </div>
  )
}

export function ShortcutBadge({
  model,
  bindingId,
  head = false,
}: { model: AppModel; bindingId: string; head?: boolean }) {
  const state = useStore(hud)
  useStore(userKeys)
  const mode = usePrefs().prefs.prefixTap
  if (state.guide?.kind !== "prefix" || mode !== "local") return null
  const caption = shortcutCaption({
    bindingId,
    reachability: reachability(model, currentSurface()),
    prefixKey: prefixKey(),
  })
  if (!caption) return null
  const stroke = allCommands().find((command) => command.id === bindingId && command.prefix)?.chords[0]
  return (
    <button
      type="button"
      className={`mono ${shortcutBadge(head)}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        if (stroke) runPrefixStroke(model, stroke)
      }}
    >
      {caption}
    </button>
  )
}
