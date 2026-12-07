import { IconSparkles, IconUserCircle } from "@tabler/icons-react"
import { type ReactNode, useState } from "react"
import { t } from "./i18n/index.ts"
import { ChipPopover, ChoiceMenu } from "./new-session-menus.tsx"
import { SHELL } from "./new-session-shell.ts"
import { type Choice, engineChipLabel, modelChipLabel, toggleEngine } from "./new-session.ts"
import { Button } from "./ui/button.tsx"
import { CLIP, ICON, RULE, TIGHT_MARK, TIGHT_WORD, rowClass } from "./ui/composer.ts"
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
  const engines = choice.engines
  if (engines.length < 2) return null
  const rows = picks.ids.map((id) => engines.find((e) => e.id === id))
  const names = rows.map((e, i) => e?.name ?? picks.ids[i] ?? "")
  const marks = rows.map((e, i) => <EngineIcon key={picks.ids[i]} icon={e?.icon} seed={names[i]} />)
  return (
    <ChipPopover
      field="engine"
      yields
      title={t("newSession.engine")}
      label={<TightLabel mark={marks} word={engineChipLabel(names) || t("newSession.engine")} />}
    >
      {(close) => (
        <ChoiceMenu
          heading={t("newSession.engine")}
          options={engines.map((e) => {
            const pinned = e.id === SHELL
            const mark = pinned ? undefined : <EngineIcon key={e.id} icon={e.icon} seed={e.name} />
            if (!props.missing) return { id: e.id, mark, label: e.name, dim: e.ready === false, pinned }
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

export function ProfileChip(props: {
  profiles: readonly string[]
  profile: string
  onProfile: (name: string) => void
}) {
  const options = [
    { id: "", label: t("newSession.profileDefault") },
    ...props.profiles.map((id) => ({ id, label: id })),
  ]
  return (
    <ChipPopover
      field="profile"
      yields="high"
      title={t("newSession.profile")}
      label={
        <TightLabel
          mark={<IconUserCircle className={ICON} aria-hidden="true" />}
          word={props.profile || t("newSession.profileDefault")}
        />
      }
    >
      {(close) => (
        <ChoiceMenu
          heading={t("newSession.profileHeading")}
          options={options}
          value={props.profile}
          digits
          onPick={(id) => {
            props.onProfile(id)
            close()
          }}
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
          mark={<IconSparkles className={ICON} aria-hidden="true" />}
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
