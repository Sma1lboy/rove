import { type ReactNode, useState } from "react"
import { useEngineIconOverrides, withIconOverride } from "./engine-icons.ts"
import { t } from "./i18n/index.ts"
import { ChipPopover, ChoiceMenu } from "./new-session-menus.tsx"
import { type Choice, engineChipLabel, modelChipLabel, toggleEngine } from "./new-session.ts"
import { Button } from "./ui/button.tsx"
import { CLIP, ICON, TIGHT_MARK, TIGHT_WORD } from "./ui/composer.ts"
import { EngineIcon, type EngineIconData } from "./ui/engine-icon.tsx"

interface EngineRow {
  readonly id: string
  readonly name: string
  readonly ready?: boolean
  readonly icon?: EngineIconData
}

function TightLabel(props: { mark: ReactNode; word: string }) {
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
}) {
  const { picks, choice } = props
  const custom = useEngineIconOverrides()
  const engines = choice.engines
  if (engines.length < 2) return null
  const rows = picks.ids.map((id) => engines.find((e) => e.id === id))
  const names = rows.map((e, i) => e?.name ?? picks.ids[i] ?? "")
  const marks = rows.map((e, i) => (
    <EngineIcon key={picks.ids[i]} icon={withIconOverride(custom, picks.ids[i] ?? "", e?.icon)} />
  ))
  return (
    <ChipPopover
      field="engine"
      title={t("newSession.engine")}
      label={<TightLabel mark={marks} word={engineChipLabel(names) || t("newSession.engine")} />}
    >
      {(close) => (
        <ChoiceMenu
          heading={t("newSession.engine")}
          options={engines.map((e) => {
            if (!props.missing) return { id: e.id, label: e.name, dim: e.ready === false }
            const gone = props.missing.has(e.id)
            return {
              id: e.id,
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
              <Button
                className="mx-2 mt-1 mb-0.5 self-start font-mono"
                data-field="compare-engines"
                hit="tight"
                onClick={() => picks.setComparing(!picks.comparing)}
              >
                {t(picks.comparing ? "compare.oneEngine" : "compare.severalEngines")}
              </Button>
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
      title={t("newSession.model")}
      label={
        <TightLabel
          mark={<ModelGlyph />}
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

function ModelGlyph() {
  return (
    <svg className={ICON} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2.5c.4 3 1.5 4.6 5.5 5.5-4 .9-5.1 2.5-5.5 5.5-.4-3-1.5-4.6-5.5-5.5 4-.9 5.1-2.5 5.5-5.5z" />
    </svg>
  )
}
