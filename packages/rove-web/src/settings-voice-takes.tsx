import { useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { Group } from "./settings-rows.tsx"
import { Button } from "./ui/button.tsx"
import { SETTINGS_STATUS } from "./ui/settings.ts"

interface Stage {
  readonly stage: string
  readonly text: string
}

export interface VoiceTake {
  readonly at: number
  readonly seconds: number
  readonly text: string
  readonly ms?: number
  readonly reason?: string
  readonly error?: string
  readonly backend?: string
  readonly language?: string | null
  readonly terms?: readonly { term: string; prompt: boolean }[]
  readonly stages?: readonly Stage[]
  readonly polish?: { model?: string; promptChars: number; contextChars: number; ms: number; error?: string | null }
}

const STAGES = ["raw", "simplified", "vocab", "phonetic", "polish", "casing"]
const stageName = (stage: string): string => (STAGES.includes(stage) ? t(`voice.takes.stage.${stage}`) : stage)
const clock = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })

function summary(take: VoiceTake): string {
  if (take.reason) return t(`voice.takes.reason.${take.reason}`)
  if (take.error) return t("voice.takes.failed", { error: take.error })
  return take.text || t("voice.takes.noText")
}

function TakeRow({ take }: { take: VoiceTake }) {
  const stages = take.stages ?? []
  return (
    <details className="py-2.5">
      <summary className="flex cursor-pointer list-none items-baseline gap-3 text-body">
        <span className="flex-none font-mono text-meta text-subtle tabular-nums">{clock(take.at)}</span>
        <span className="flex-none font-mono text-meta text-muted tabular-nums">{take.seconds.toFixed(1)}s</span>
        <span className={`min-w-0 flex-1 truncate ${take.reason || take.error ? "text-muted" : "text-ink"}`}>
          {summary(take)}
        </span>
        {take.ms !== undefined && (
          <span className="flex-none font-mono text-meta text-muted tabular-nums">{take.ms} ms</span>
        )}
      </summary>
      {stages.length > 0 && (
        <div className="mt-2.5 flex flex-col gap-2.5 pl-1">
          <p className="m-0 font-mono text-meta text-subtle">
            {[take.backend, take.language, take.terms && t("voice.takes.terms", { count: take.terms.length })]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {take.terms && take.terms.length > 0 && (
            <p className="m-0 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-meta">
              {take.terms.map((term) => (
                <span key={term.term} className={term.prompt ? "text-ink" : "text-subtle"}>
                  {term.term}
                </span>
              ))}
              <span className="text-subtle">— {t("voice.takes.promptLegend")}</span>
            </p>
          )}
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {stages.map((stage, i) => {
              const changed = i > 0 && stage.text !== stages[i - 1]?.text
              return (
                <li
                  key={stage.stage}
                  className={`flex flex-col gap-0.5 border-l-2 pl-2.5 ${changed ? "border-accent" : "border-line"}`}
                >
                  <span className="flex items-baseline gap-2 text-meta">
                    <span className="text-muted">{stageName(stage.stage)}</span>
                    {changed && <span className="text-accent">{t("voice.takes.changed")}</span>}
                    {i > 0 && !changed && <span className="text-subtle">{t("voice.takes.same")}</span>}
                  </span>
                  {(changed || i === 0) && (
                    <span className="whitespace-pre-wrap text-body text-ink">{stage.text || "—"}</span>
                  )}
                </li>
              )
            })}
          </ol>
          {take.polish && (
            <p className="m-0 font-mono text-meta text-subtle">
              {t("voice.takes.polish", {
                model: take.polish.model ?? "?",
                ms: take.polish.ms,
                prompt: take.polish.promptChars,
                context: take.polish.contextChars,
              })}
              {take.polish.error && <span className="text-error"> · {take.polish.error}</span>}
            </p>
          )}
        </div>
      )}
    </details>
  )
}

export function VoiceTakes({ client }: { client: BridgeClient }) {
  const [takes, setTakes] = useState<readonly VoiceTake[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setBusy(true)
    try {
      const reply = await client.request<{ takes: VoiceTake[] }>("voice.takes")
      setTakes(reply.takes)
      setError(null)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Group title={t("voice.takes.title")} hint={t("voice.takes.hint")}>
      <div className="flex items-center justify-between gap-3 py-3">
        <span className="text-meta text-muted">
          {error ?? (takes ? t("voice.takes.count", { count: takes.length }) : t("voice.takes.notLoaded"))}
        </span>
        <Button variant="action" disabled={busy} onClick={() => void load()}>
          {takes ? t("voice.takes.refresh") : t("voice.takes.load")}
        </Button>
      </div>
      {takes?.length === 0 && <p className={SETTINGS_STATUS}>{t("voice.takes.empty")}</p>}
      {takes?.map((take) => (
        <TakeRow key={`${take.at}-${take.seconds}`} take={take} />
      ))}
    </Group>
  )
}
