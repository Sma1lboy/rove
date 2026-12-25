import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { CLIP } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { FORM_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { type ReactNode, useId } from "react"
import { t } from "../i18n/index.ts"
import { ChipPopover } from "../new-session/new-session-menus.tsx"
import { engineChipLabel } from "../new-session/new-session.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { ENGINE_MARKS } from "../ui/chat/composer.ts"
import { HINT } from "../ui/controls/text.ts"
import { type EngineCompare, EnginePanel, PanelFrame } from "./engine-panel.tsx"
import { type EngineSets, type PanelEngine, modelLabel, setLabel } from "./engine-set.ts"

const QUIET = "@max-sm/bar:group-data-tight/bar:sr-only"
const LOOK = {
  bar: { yields: true },
  chat: { chat: true, sans: true, align: "end" },
} as const

export interface EngineChipCompare extends EngineCompare {
  readonly offered: boolean
  set(on: boolean): void
}

export function EngineSetChip(props: {
  engines: readonly PanelEngine[]
  sets: EngineSets
  onEngine: (id: string) => void
  look: keyof typeof LOOK | "form"
  compare?: EngineChipCompare
  note?: ReactNode
  disabled?: boolean
}) {
  const { engines, sets, compare, look } = props
  const id = useId()
  const several = compare?.on === true
  const ids = several ? compare.ids : [sets.set.engine]
  const rows = ids.map((id) => engines.find((e) => e.id === id))
  const engine = rows[0]
  const { model, effort } = sets.set
  const markOnly = look === "bar" && !several && engine && !engine.bare && model
  const name = several
    ? engineChipLabel(rows.map((e, i) => e?.name ?? ids[i] ?? ""))
    : engine || sets.set.engine
      ? setLabel(engine, { ...sets.set, effort: "" }, sets.set.engine)
      : t("newChat.choose")
  const label = several || !effort ? name : `${name} · ${effort}`
  return (
    <ChipPopover
      field="engine"
      tall
      {...(look === "form" ? { action: { id, onFocus: () => {}, className: FORM_HEIGHT } } : LOOK[look])}
      disabled={props.disabled}
      title={`${t("enginePick.title")}: ${label}`}
      label={
        <>
          {engine && !engine.bare && (
            <span className={ENGINE_MARKS}>
              {rows.map((e, i) => (
                <EngineIcon key={ids[i]} icon={e?.icon} seed={e?.name ?? ids[i]} />
              ))}
            </span>
          )}
          <span className={`flex min-w-0 ${look === "bar" ? QUIET : ""}`}>
            <span data-engine-name className={CLIP}>
              {markOnly ? (
                <>
                  <span className="narrow:sr-only">{engine.name} · </span>
                  {modelLabel(engine, model)}
                </>
              ) : (
                name
              )}
            </span>
            {!several && effort && <span className="flex-none whitespace-pre"> · {effort}</span>}
          </span>
          {look === "form" && <Chevron className="flex-none text-subtle-foreground" />}
        </>
      }
    >
      {(close) => (
        <PanelFrame
          foot={
            (props.note || (compare?.offered && engines.length > 1)) && (
              <>
                {props.note}
                {compare?.offered && (
                  <div className="flex items-center justify-between gap-3">
                    <Button variant="link" data-field="compare-engines" onClick={() => compare.set(!compare.on)}>
                      {t(compare.on ? "compare.oneEngine" : "compare.severalEngines")}
                    </Button>
                    {ids.length > 1 && <span className={HINT}>{t("compare.starts", { count: ids.length })}</span>}
                  </div>
                )}
              </>
            )
          }
        >
          <EnginePanel
            engines={engines}
            sets={sets}
            onEngine={props.onEngine}
            compare={compare}
            autoFocus
            onEnter={close}
          />
        </PanelFrame>
      )}
    </ChipPopover>
  )
}
