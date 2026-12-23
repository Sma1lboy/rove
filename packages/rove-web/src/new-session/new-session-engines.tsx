import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { CLIP, RULE, rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type ReactNode, useState } from "react"
import { t } from "../i18n/index.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { ENGINE_MARKS, TIGHT_MARK, TIGHT_WORD } from "../ui/chat/composer.ts"
import { ChipPopover, ChoiceMenu } from "./new-session-menus.tsx"
import { SHELL } from "./new-session-shell.ts"
import { type Choice, engineChipLabel, modelChipLabel, toggleEngine } from "./new-session.ts"

interface EngineRow {
  readonly id: string
  readonly name: string
  readonly ready?: boolean
  readonly installed?: boolean
  readonly icon?: EngineIconData
}

export function TightLabel(props: { mark: ReactNode; word: string }) {
  return (
    <>
      <span className={TIGHT_MARK}>{props.mark}</span>
      <span className={`${CLIP} ${TIGHT_WORD}`}>{props.word}</span>
    </>
  )
}

export interface EnginePicks {
  readonly ids: readonly string[]
  readonly comparing: boolean
  setComparing(on: boolean): void
  toggle(id: string): void
}

export function useEnginePicks(
  choice: { readonly engine: string; readonly setEngine: (id: string) => void },
  available: boolean,
): EnginePicks {
  const [list, setList] = useState<readonly string[] | null>(null)
  const comparing = available && list !== null
  const ids = comparing ? list : choice.engine ? [choice.engine] : []
  return {
    ids,
    comparing,
    setComparing: (on) => setList(on ? ids : null),
    toggle(id) {
      const next = toggleEngine(ids, id)
      setList(next)
      if (next[0] && next[0] !== choice.engine) choice.setEngine(next[0])
    },
  }
}

export function EngineChip(props: {
  choice: { readonly engines: readonly EngineRow[]; readonly engine: string; readonly setEngine: (id: string) => void }
  picks: EnginePicks
  available: boolean
  missing: ReadonlySet<string> | undefined
  required?: boolean
}) {
  const { picks, choice } = props
  const engines = choice.engines
  if (engines.length < 2 && !props.required) return null
  const rows = picks.ids.map((id) => engines.find((e) => e.id === id))
  const names = rows.map((e, i) => e?.name ?? picks.ids[i] ?? "")
  const hasIcons = rows.length > 0 && rows.every((row) => row?.icon)
  const label = engineChipLabel(names) || t("newSession.engine")
  const marks = rows.map((e, i) => <EngineIcon key={picks.ids[i]} icon={e?.icon} seed={names[i]} />)
  return (
    <ChipPopover
      field="engine"
      yields
      title={hasIcons ? names.join(" + ") : t("newSession.engine")}
      label={
        props.required && !choice.engine ? (
          t("newChat.choose")
        ) : hasIcons ? (
          <>
            <span className={ENGINE_MARKS}>{marks}</span>
            <span data-engine-name className={`${CLIP} @max-sm/bar:group-data-tight/bar:sr-only`}>
              {label}
            </span>
          </>
        ) : (
          <TightLabel mark={marks} word={label} />
        )
      }
    >
      {(close) => (
        <ChoiceMenu
          heading={t("newSession.engine")}
          options={engines.map((e) => {
            const pinned = e.id === SHELL
            const mark = pinned ? undefined : <EngineIcon key={e.id} icon={e.icon} seed={e.name} />
            if (!props.missing)
              return {
                id: e.id,
                mark,
                label: e.name,
                dim: e.ready === false,
                pinned,
                note: e.installed === true && e.ready === false ? t("newSession.engineSignIn") : undefined,
              }
            const gone = props.missing.has(e.id)
            return {
              id: e.id,
              mark,
              pinned,
              label: gone ? t("newSession.engineMissing", { engine: e.name }) : e.name,
              disabled: gone,
            }
          })}
          value={choice.engine}
          {...(picks.comparing ? { values: picks.ids } : {})}
          onPick={(id) => {
            if (picks.comparing) return picks.toggle(id)
            choice.setEngine(id)
            close()
          }}
          footer={
            props.available && engines.length > 1 ? (
              <>
                <div className={RULE} />
                <Button
                  variant="row"
                  className={`${rowClass({ cursor: false })} hover:bg-hover`}
                  data-field="compare-engines"
                  onClick={() => picks.setComparing(!picks.comparing)}
                >
                  {t(picks.comparing ? "compare.oneEngine" : "compare.severalEngines")}
                </Button>
              </>
            ) : null
          }
        />
      )}
    </ChipPopover>
  )
}

export function ModelChip(props: {
  models: readonly Choice[]
  model: string
  onModel: (id: string) => void
}) {
  return (
    <ChipPopover
      field="model"
      yields="high"
      title={t("newSession.model")}
      label={
        <TightLabel
          mark={<Icon name="sparkles" />}
          word={modelChipLabel(props.models, props.model, t("newSession.modelDefault"))}
        />
      }
    >
      {(close) => (
        <ChoiceMenu
          heading={t("newSession.modelHeading")}
          options={props.models}
          value={props.model}
          digits
          onPick={(id) => {
            props.onModel(id)
            close()
          }}
        />
      )}
    </ChipPopover>
  )
}
