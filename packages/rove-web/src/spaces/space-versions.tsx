import type { SpaceInfo, SpaceRequests, SpaceVersion } from "@sma1lboy/rove-mod-sdk/contract"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Arrive, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { ago } from "../lib/when.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { dialog, toast } from "../ui.ts"
import { Chip } from "../ui/controls/chip.tsx"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SV_ITEM, SV_PICK, SV_PICK_ACTIONS, SV_ROW, SV_SHARED, SV_SUB, SV_TITLE } from "../ui/pages/spaces.ts"
import { PageEmpty } from "../ui/shell/page-frame.tsx"
import { spacesOf } from "./space-list.ts"
import { SpaceTool } from "./space-tool.tsx"

interface Props {
  readonly client: BridgeClient
  readonly info: SpaceInfo
}
type Back = "page" | "both"

export const waysBack = ({ rev }: SpaceVersion, newest: boolean): readonly Back[] => [
  ...(newest ? [] : (["page"] as const)),
  ...(rev === undefined ? [] : (["both"] as const)),
]

const codeOf = (err: unknown) => (err instanceof BridgeRequestError ? err.code : undefined)
const messageOf = (err: unknown): string => {
  const code = codeOf(err)
  if (code === "SPACE_LINK_OPEN") return t("spaces.versions.linkOpen")
  if (code === "SPACE_NO_VERSION") return t("spaces.versions.lost")
  return err instanceof Error ? err.message : String(err)
}

export const restoreOf = (space: string, { version, rev }: SpaceVersion, back: Back) => ({
  space,
  version,
  data: back === "both" && rev !== undefined,
})

export const openVersions = ({ client, info }: Props): void =>
  dialog.set(<VersionsDialog client={client} space={info.space} />)

export function SpaceVersions({ client, info }: Props) {
  useLocale()
  if (useNarrow()) return null
  return <SpaceTool icon="history" label={t("spaces.versions.name")} onClick={() => openVersions({ client, info })} />
}

function VersionsDialog({ client, space }: { client: BridgeClient; space: string }) {
  useLocale()
  const info = useStore(spacesOf(client))?.find((one) => one.space === space)
  return (
    <DialogShell title={t("spaces.versions.name")} keeps>
      <div className={DIALOG_BODY}>
        {info ? (
          <>
            <VersionList client={client} info={info} />
            {info.shared && <SharedData client={client} space={space} />}
          </>
        ) : (
          <PageEmpty>{t("spaces.gone")}</PageEmpty>
        )}
      </div>
    </DialogShell>
  )
}

function VersionList({ client, info }: Props) {
  const { space, version, good, shared } = info
  const read = useRemembered<SpaceRequests["space.versions"]["out"]>(
    client,
    "space.versions",
    { space },
    { cue: `${version} ${good} ${shared}` },
  )
  const [picked, setPicked] = useState<number | null>(null)
  const listed = useRef(false)
  const versions = read.value?.versions
  useEffect(() => {
    listed.current = versions !== undefined
  }, [versions])
  if (!versions || read.failed)
    return <SectionPending failed={read.failed} error={read.error} row="h-12" onRetry={read.reload} />
  if (versions.length === 0) return <PageEmpty>{t("spaces.versions.none")}</PageEmpty>
  return (
    <Stale stale={read.stale}>
      <ul className="m-0 flex list-none flex-col p-0" data-space-versions>
        {versions.map((one) => (
          <VersionRow
            key={one.version}
            client={client}
            space={space}
            one={one}
            current={one.version === good}
            newest={one.version === version}
            fresh={listed.current}
            picked={picked === one.version}
            onPick={(on) => setPicked(on ? one.version : null)}
          />
        ))}
      </ul>
    </Stale>
  )
}

function VersionRow(props: {
  client: BridgeClient
  space: string
  one: SpaceVersion
  current: boolean
  newest: boolean
  fresh: boolean
  picked: boolean
  onPick: (on: boolean) => void
}) {
  const { one, picked, onPick } = props
  const [fresh] = useState(props.fresh)
  const opener = useRef<HTMLButtonElement>(null)
  const ways = waysBack(one, props.newest)
  const going = useRef(false)
  const asked = useRef(props.newest)
  if (!going.current) asked.current = props.newest
  const close = () => {
    onPick(false)
    opener.current?.focus()
  }
  return (
    <li className={SV_ITEM} data-version={one.version}>
      <Arrive fresh={fresh} plain>
        <div className={SV_ROW}>
          <div className="min-w-0 flex-1">
            <div className={SV_TITLE}>
              {t("spaces.versions.one", { n: one.version })}
              {props.current && <Chip tone="accent">{t("spaces.versions.current")}</Chip>}
              {!one.good && <Chip tone="muted">{t("spaces.versions.notGoodYet")}</Chip>}
            </div>
            <p className={SV_SUB} title={new Date(one.at).toLocaleString()}>
              {ago(one.at)}
              {one.rev === undefined && ` · ${t("spaces.versions.pageOnly")}`}
            </p>
          </div>
          {ways.length > 0 && (
            <Button
              variant="link"
              ref={opener}
              aria-expanded={picked}
              aria-label={t(props.newest ? "spaces.versions.dataTo" : "spaces.versions.backTo", { n: one.version })}
              onClick={() => onPick(!picked)}
            >
              {t(props.newest ? "spaces.versions.data" : "spaces.versions.back")}
            </Button>
          )}
        </div>
      </Arrive>
      {picked && ways.length > 0 && (
        <GoBack
          key={String(asked.current)}
          client={props.client}
          space={props.space}
          one={one}
          newest={asked.current}
          onGoing={(on) => {
            going.current = on
          }}
          onClose={close}
        />
      )}
    </li>
  )
}

function GoBack({
  client,
  space,
  one,
  newest,
  onGoing,
  onClose,
}: {
  client: BridgeClient
  space: string
  one: SpaceVersion
  newest: boolean
  onGoing: (on: boolean) => void
  onClose: () => void
}) {
  const ways = waysBack(one, newest)
  const [back, setBack] = useState<Back>(ways[0] ?? "page")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const note = back === "both" ? "bothNote" : ways.length > 1 ? "pageNote" : "goneNote"
  useEffect(() => {
    const el = box.current
    const grown = el?.getAnimations().map((run) => run.finished) ?? []
    void Promise.allSettled(grown).then(() => el?.isConnected && el.scrollIntoView({ block: "nearest" }))
  }, [])
  const go = async () => {
    setBusy(true)
    onGoing(true)
    setError(null)
    try {
      /* act-ok: 3 button has busy */
      await client.request("space.restore", restoreOf(space, one, back))
      toast(t(newest ? "spaces.versions.wentData" : "spaces.versions.went", { n: one.version }), "success")
      onClose()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
    onGoing(false)
  }
  return (
    <Arrive fresh plain leave={() => true} ref={box}>
      <div className={SV_PICK} data-go-back>
        {ways.length > 1 && (
          <Segmented<Back>
            label={t("spaces.versions.what")}
            value={back}
            picks={[
              { value: "page", label: t("spaces.versions.page") },
              { value: "both", label: t("spaces.versions.both") },
            ]}
            onPick={(next) => !busy && setBack(next)}
          />
        )}
        <p className={SV_SUB}>
          <Swap on={note}>{t(`spaces.versions.${note}`)}</Swap>
        </p>
        <ErrorLine>{error}</ErrorLine>
        <div className={SV_PICK_ACTIONS}>
          <Button disabled={busy} onClick={onClose}>
            {t("dialog.cancel")}
          </Button>
          <Button tone="primary" busy={busy} onClick={() => void go()}>
            {t(newest ? "spaces.versions.dataTo" : "spaces.versions.backTo", { n: one.version })}
          </Button>
        </div>
      </div>
    </Arrive>
  )
}

function SharedData({ client, space }: { client: BridgeClient; space: string }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [noCopy, setNoCopy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const to = noCopy ? "empty" : "before"
  const action = t(noCopy ? "spaces.versions.empty" : "spaces.versions.clear")
  const close = () => {
    setAsking(false)
    opener.current?.focus()
  }
  const clear = async () => {
    setBusy(true)
    setError(null)
    try {
      /* act-ok: 3 button has busy */
      await client.request("space.clearShared", { space, to })
      toast(t("spaces.versions.cleared"), "success")
    } catch (err) {
      if (codeOf(err) === "SPACE_NO_COPY") setNoCopy(true)
      else setError(messageOf(err))
    }
    setBusy(false)
    close()
  }
  return (
    <Arrive fresh={false} plain leave={() => true}>
      <section className={SV_SHARED} data-shared-data>
        <p className={SV_SUB}>
          <Swap on={noCopy}>{t(noCopy ? "spaces.versions.noCopy" : "spaces.versions.shared")}</Swap>
        </p>
        <Button
          ref={opener}
          variant="linkDanger"
          disabled={busy}
          aria-expanded={asking}
          onClick={() => {
            setError(null)
            setAsking(!asking)
          }}
        >
          {action}
        </Button>
        <ErrorLine>{error}</ErrorLine>
        {asking && (
          <div className="self-stretch">
            <ConfirmInline
              body={t(noCopy ? "spaces.versions.emptyBody" : "spaces.versions.clearBody")}
              action={action}
              busy={busy}
              onCancel={close}
              onConfirm={() => void clear()}
            />
          </div>
        )}
      </section>
    </Arrive>
  )
}
