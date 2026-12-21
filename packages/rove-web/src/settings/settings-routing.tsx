import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { SETTINGS_FLASH, SETTINGS_NAME, SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, ReadOnlyRow, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { useNarrow } from "../shell/layout.ts"
import { toast } from "../ui.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  SETTINGS_ACTIONS,
  SETTINGS_BODY,
  SETTINGS_INPUT,
  SETTINGS_NAV_CHEVRON,
  SETTINGS_OPEN_ROW,
  SETTINGS_TEXT_STACK,
  TIER_EDITOR,
  TIER_HEAD,
  TIER_ROW,
} from "../ui/pages/settings.ts"
import { ts, tt } from "./settings-copy.ts"

interface Tier {
  readonly tier: "swift" | "standard" | "deep"
  readonly engine: string
  readonly engineName: string
  readonly model: string | null
  readonly effort: string | null
  readonly block: string | null
}
interface PickableEngine {
  readonly id: string
  readonly name: string
  readonly effortLevels: readonly string[]
  readonly takesModel: boolean
}
interface Classifier {
  readonly mode: "off" | "jev" | "custom"
  readonly endpointHost: string
  readonly canCustom: boolean
  readonly threshold: number
  readonly keyConfigured: boolean
  readonly keySource: "env" | "file" | "none"
  readonly keyEnv?: string
}
interface Routing {
  readonly configured: boolean
  readonly tiers: readonly Tier[]
  readonly engines: readonly PickableEngine[]
  readonly classifier: Classifier
}

function TierEditor(props: {
  tier: Tier
  engines: readonly PickableEngine[]
  onSave: (engine: string, model: string, effort: string) => void
  onCancel: () => void
}) {
  const [engine, setEngine] = useState(props.tier.engine)
  const [model, setModel] = useState(props.tier.model ?? "")
  const [effort, setEffort] = useState(props.tier.effort ?? "")
  const picked = props.engines.find((e) => e.id === engine)
  const narrow = useNarrow()
  return (
    <form
      className={TIER_EDITOR}
      onSubmit={(e) => {
        e.preventDefault()
        props.onSave(engine, picked?.takesModel ? model.trim() : "", effort)
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          e.nativeEvent.stopImmediatePropagation()
          props.onCancel()
        }
      }}
    >
      <Segmented
        label={ts("sections.engines")}
        value={engine}
        picks={props.engines.map((e) => ({ value: e.id, label: e.name }))}
        onPick={(id) => {
          const next = props.engines.find((e) => e.id === id)
          setEngine(id)
          if (next && !next.effortLevels.includes(effort)) setEffort("")
          if (next && !next.takesModel) setModel("")
        }}
      />
      {picked && picked.effortLevels.length > 0 && (
        <Segmented
          label={t("prefs.tierEffort")}
          value={effort}
          picks={["", ...picked.effortLevels].map((level) => ({
            value: level,
            label: level || ts("autoRouting.engineDefault"),
          }))}
          onPick={setEffort}
        />
      )}
      {picked?.takesModel && (
        <input
          className={SETTINGS_INPUT}
          value={model}
          spellCheck={false}
          placeholder={ts("autoRouting.engineDefault")}
          aria-label={t("prefs.tierModel")}
          onChange={(e) => setModel(e.target.value)}
        />
      )}
      <div className={SETTINGS_ACTIONS}>
        <Button variant={narrow ? undefined : "link"} onClick={props.onCancel}>
          {t("dialog.cancel")}
        </Button>
        <Button tone="primary" type="submit">
          {ts("action.save")}
        </Button>
      </div>
    </form>
  )
}

export function RoutingSection({ client }: { client: BridgeClient }) {
  const {
    value: routing,
    stale,
    failed,
    error,
    reload: load,
  } = useRemembered<Routing>(client, "autoRouting.get", undefined)
  const [editing, setEditing] = useState<Tier["tier"] | null>(null)
  const narrow = useNarrow()
  const write = (op: string, args: Record<string, unknown>) =>
    client
      .request(op, args)
      .then(load)
      .catch((e) => toast(errorText(e), "error"))
  if (!routing) return <SectionPending failed={failed} error={error} onRetry={load} />
  const c = routing.classifier
  const modes: { value: Classifier["mode"]; label: string }[] = [
    { value: "off", label: ts("autoRouting.classifierOff") },
    { value: "jev", label: "jev" },
    ...(c.canCustom || c.mode === "custom"
      ? [{ value: "custom" as const, label: ts("autoRouting.classifierCustomLabel") }]
      : []),
  ]
  const modeHint =
    c.mode === "off"
      ? ts("autoRouting.classifierOffHint")
      : c.mode === "jev"
        ? ts("autoRouting.classifierJevHint")
        : ts("autoRouting.classifierCustomHint")
  const keyLine =
    c.keySource === "env"
      ? ts("autoRouting.keyPresentEnv", { env: c.keyEnv ?? "" })
      : c.keySource === "file"
        ? ts("autoRouting.keySaved")
        : c.keyConfigured
          ? ts("autoRouting.keyMissing")
          : ts("autoRouting.keyCustomUnused")
  return (
    <Stale stale={stale} className={SETTINGS_BODY}>
      <Group hint={ts("autoRouting.hint")}>
        {!routing.configured && <Row label={<span className="text-warning">{ts("autoRouting.unconfigured")}</span>} />}
        {routing.tiers.map((row) => {
          const toggle = () => setEditing(editing === row.tier ? null : row.tier)
          const target = (
            <span className={`${SETTINGS_NOTE} min-w-0 truncate`}>
              {[
                row.engineName,
                row.model ?? ts("autoRouting.engineDefault"),
                row.effort ?? ts("autoRouting.engineDefault"),
              ].join(" · ")}
            </span>
          )
          const verdict = (
            <span className={`text-meta ${row.block ? "text-warning" : "text-success"}`}>
              {(row.block ? ts("autoRouting.unavailable", { reason: row.block }) : ts("autoRouting.ready")).replace(
                /^(\S )(.)/,
                (_, mark: string, first: string) => mark + first.toUpperCase(),
              )}
            </span>
          )
          return (
            <div
              key={row.tier}
              className={`${TIER_ROW} ${SETTINGS_FLASH}`}
              data-setting-id={`autoRouting.tier.${row.tier}`}
            >
              {narrow ? (
                <Button
                  variant="row"
                  className={SETTINGS_OPEN_ROW}
                  aria-expanded={editing === row.tier}
                  onClick={toggle}
                >
                  <span className={SETTINGS_TEXT_STACK}>
                    <span className={SETTINGS_NAME}>{tt(`tier.${row.tier}`)}</span>
                    {target}
                    <span className={SETTINGS_NOTE}>{tt(`tierDesc.${row.tier}`)}</span>
                    {verdict}
                  </span>
                  <Chevron right={editing !== row.tier} className={SETTINGS_NAV_CHEVRON} />
                </Button>
              ) : (
                <>
                  <div className={TIER_HEAD}>
                    <span className={SETTINGS_NAME}>{tt(`tier.${row.tier}`)}</span>
                    {target}
                    <Button className="ml-auto" onClick={toggle}>
                      {t("prefs.tierEdit")}
                    </Button>
                  </div>
                  <span className={SETTINGS_NOTE}>{tt(`tierDesc.${row.tier}`)}</span>
                  {verdict}
                </>
              )}
              {editing === row.tier && (
                <TierEditor
                  tier={row}
                  engines={routing.engines}
                  onCancel={() => setEditing(null)}
                  onSave={(engine, model, effort) => {
                    setEditing(null)
                    void write("autoRouting.setTier", { tier: row.tier, engine, model, effort })
                  }}
                />
              )}
            </div>
          )
        })}
      </Group>
      <Group title={ts("autoRouting.classifierTitle")} hint={ts("autoRouting.classifierHint")}>
        <Row
          label={
            <span className="flex items-start gap-2 text-meta text-muted-foreground">
              <Mark is="alert" className={`mt-0.5 ${c.mode === "off" ? "" : "text-warning"}`} />
              <span>{codeText(ts("autoRouting.classifierDataFlow").replace(/^! /, ""))}</span>
            </span>
          }
        />
        <Choice
          settingId="autoRouting.classifier"
          label={ts("autoRouting.classifierLabel")}
          hint={modeHint.replace(/^[—\s]+/, "")}
          value={c.mode}
          picks={modes}
          onPick={(mode) => void write("autoRouting.setClassifier", { mode })}
        />
      </Group>
      <Group title={t("prefs.classifierConnection")} hint={t("prefs.editInTui")}>
        <ReadOnlyRow
          settingId="autoRouting.endpoint"
          label={ts("autoRouting.endpointLabel")}
          value={c.endpointHost || t("prefs.unset")}
        />
        <ReadOnlyRow
          settingId="autoRouting.threshold"
          label={ts("autoRouting.thresholdLabel")}
          value={c.threshold.toFixed(2)}
        />
        <Row settingId="autoRouting.key" label={ts("autoRouting.keyLabel")} hint={keyLine} />
      </Group>
    </Stale>
  )
}
