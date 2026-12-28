import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { Place } from "../lib/kept/scroll-hold.ts"
import { useStore } from "../store.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SPACE_LINE, SPACE_STAGE, SPACE_STAGE_INSET } from "../ui/pages/spaces.ts"
import { PageEmpty } from "../ui/shell/page-frame.tsx"
import { RunLine, useRuns } from "./run-line.tsx"
import { type Loaded, type PageKeys, SpaceFrame } from "./space-frame.tsx"
import { type LiveSpace, holdSpace } from "./space-live.ts"
import { type Stage, nextVersion, swapIn } from "./space-stage.ts"
import { watchTheme } from "./space-theme.ts"
import { UnsavedLine } from "./unsaved-line.tsx"

const FADE_MS = 200
const NOTHING_SHOWN: Stage = { shown: null, broken: {} }

export interface OpenSpaceProps {
  readonly client: BridgeClient
  readonly info: Pick<SpaceInfo, "space" | "title" | "version" | "good" | "error">
  readonly guest?: boolean
  readonly session?: string
  readonly keys?: PageKeys
  readonly inset?: boolean
  readonly onSession?: (id: string) => void
}

export function OpenSpace(props: OpenSpaceProps) {
  const { client, info } = props
  const [live, setLive] = useState<LiveSpace | null>(null)
  useEffect(() => {
    const held = holdSpace(client, info.space)
    setLive(held.live)
    const unwatch = watchTheme(() => held.live.retheme())
    return () => {
      unwatch()
      held.release()
    }
  }, [client, info.space])
  return live && <Versions {...props} live={live} />
}

function Versions({
  client,
  info,
  live,
  guest,
  session,
  keys,
  inset,
  onSession,
}: OpenSpaceProps & { live: LiveSpace }) {
  const failed = useStore(live.failed)
  const [stage, setStage] = useState(NOTHING_SHOWN)
  const [leaving, setLeaving] = useState<number | null>(null)
  const [unsupported, setUnsupported] = useState<"old" | "cut" | null>(null)
  const [address, setAddress] = useState<string | null>(null)
  const typedAt = useRef(0)
  const place = useRef<Place | null>(null)
  const waiting = useRef(0)
  const fading = useRef(0)
  const next = nextVersion(stage, info)
  useEffect(() => () => window.clearTimeout(fading.current), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: another version to try is the trigger
  useEffect(() => () => window.clearTimeout(waiting.current), [next])

  const swap = (version: number, since = Date.now()): void => {
    const wait = stage.shown === null ? 0 : swapIn(typedAt.current, since, Date.now())
    if (wait > 0) {
      waiting.current = window.setTimeout(() => swap(version, since), wait)
      return
    }
    setLeaving(stage.shown)
    setStage(({ broken }) => ({ shown: version, broken }))
    window.clearTimeout(fading.current)
    fading.current = window.setTimeout(() => setLeaving(null), FADE_MS)
  }
  const leaveOut = (version: number, errors: readonly string[]): void =>
    setStage(({ shown, broken }) => ({ shown, broken: { ...broken, [version]: errors } }))
  const loaded = (version: number, { ok, errors }: Loaded): void => {
    if (!guest) client.request("space.report", { space: info.space, version, ok, errors }).catch(() => {})
    if (ok) swap(version)
    else leaveOut(version, errors)
  }
  const cannotOpen = (version: number, why: "old" | "cut"): void => {
    if (stage.shown === null) setUnsupported(why)
    else leaveOut(version, [t(why === "old" ? "spaces.tooOld" : "spaces.cut")])
  }
  const open = (target: string): void => {
    if (target.startsWith("https://")) setAddress((asked) => asked ?? target)
    else onSession?.(target)
  }
  const runs = useRuns(client, live)

  if (unsupported === "old") return <PageEmpty>{t("spaces.tooOld")}</PageEmpty>
  if (unsupported)
    return (
      <PageEmpty action={{ label: t("spaces.again"), onClick: () => setUnsupported(null) }}>
        {t("spaces.cut")}
      </PageEmpty>
    )
  const why = failed ?? info.error
  const { shown } = stage
  const broke = stage.broken[info.version]
  if (shown === null && next === null)
    return (
      <PageEmpty action={broke && { label: t("spaces.again"), onClick: () => setStage(NOTHING_SHOWN) }}>
        {broke ? t("spaces.broken", { error: broke[0] ?? "" }) : (why ?? t("spaces.empty"))}
      </PageEmpty>
    )
  const frames = [...new Set([leaving, shown, next])].filter((version) => version !== null)
  return (
    <>
      {why && <ErrorLine className={SPACE_LINE}>{why}</ErrorLine>}
      {broke && shown !== null && (
        <Arrive fresh plain leave={() => true}>
          <div className={SPACE_LINE}>
            <ErrorLine className="min-w-0 flex-1">{t("spaces.kept", { error: broke[0] ?? "" })}</ErrorLine>
            <Button onClick={() => setStage(({ shown }) => ({ shown, broken: {} }))}>{t("spaces.again")}</Button>
          </div>
        </Arrive>
      )}
      {address && (
        <Arrive fresh plain leave={() => true}>
          <div className={SPACE_LINE}>
            <span className="min-w-0 flex-1 wrap-anywhere">{t("spaces.wantsOpen", { address })}</span>
            <Button onClick={() => setAddress(null)}>{t("dialog.cancel")}</Button>
            <Button
              tone="primary"
              onClick={() => {
                window.open(address, "_blank", "noopener,noreferrer")
                setAddress(null)
              }}
            >
              {t("spaces.open")}
            </Button>
          </div>
        </Arrive>
      )}
      {runs.asking && <RunLine key={runs.asking.id} live={live} asking={runs.asking} />}
      <div className={inset ? SPACE_STAGE_INSET : SPACE_STAGE} data-space={info.space}>
        {shown === null && <SectionPending failed={false} className="p-4" onRetry={() => {}} />}
        {frames.map((version) => (
          <SpaceFrame
            key={version}
            client={client}
            live={live}
            title={info.title}
            version={version}
            session={session}
            keys={keys}
            seen={version === shown}
            leaving={version === leaving}
            place={place.current}
            onLoaded={(said) => loaded(version, said)}
            onUnsupported={(why) => cannotOpen(version, why)}
            onOpen={open}
            onRun={runs.run}
            onTyping={() => {
              typedAt.current = Date.now()
            }}
            onPlace={(at) => {
              if (version === shown) place.current = at
            }}
          />
        ))}
        <UnsavedLine kept={live.kept} />
      </div>
    </>
  )
}
