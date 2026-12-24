import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, type SyntheticEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { BridgeRequestError } from "../bridge.ts"
import { relayMediaPage } from "../browser/local-proxy-client.ts"
import { fileByHand } from "../files/cut-short.ts"
import { useOpenedAgain } from "../files/open-again.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { isMachineAway, useMachineRetry } from "../machines/machine-away.ts"
import { relayed } from "../relay/relay-transport.ts"
import * as s from "../ui/media.ts"
import type { MediaKind } from "./artifact.ts"
import { type FileSource, readFileParts } from "./file-parts.ts"
import { fileShown, isGone } from "./live-reload.ts"
import { readFailure, sizeText } from "./read-failure.ts"

const MAX_DOWNLOAD = 200 * 1024 * 1024

interface MediaClient {
  request<T>(op: string, args?: Record<string, unknown>): Promise<T>
  onOpen(hook: () => void): () => void
}

interface MediaReply {
  readonly url: string
  readonly size: number
  readonly version?: string
  readonly relayShare?: number
  readonly relaySpent?: boolean
}

interface Ready {
  readonly kind: "ready"
  readonly url: string
  readonly size: number
  readonly read?: number
  readonly again?: number
  readonly play?: boolean
  readonly lost?: boolean
  readonly away?: boolean
}

type Load =
  | { readonly kind: "asking" }
  | { readonly kind: "tap"; readonly size: number; readonly url?: string }
  | { readonly kind: "loading"; readonly size: number; readonly part: number }
  | Ready
  | {
      readonly kind: "failed"
      readonly text: string
      readonly url?: string
      readonly lost?: boolean
      readonly away?: boolean
      readonly stays?: boolean
    }

const failure = (err: unknown): Extract<Load, { kind: "failed" }> => ({
  kind: "failed",
  text: readFailure(err),
  lost: err instanceof BridgeRequestError && err.code === "NOT_CONNECTED",
  away: isMachineAway(err),
  stays: err instanceof BridgeRequestError && err.code === "RELAY_MEDIA_SPENT",
})

const RELAY_MEDIA = "/relay-media/"
const PAGE_WAIT_MS = 300
const COSTLY = 0.1
const RESUME_MS = 3_000
const RENEW_EVERY_MS = 5_000
const CUT_AGAIN_MS = 10_000
interface Left {
  readonly time: number
  readonly playing: boolean
  readonly at: number
  readonly muted: boolean
  readonly volume: number
}
const left = new Map<string, Left>()

interface PlayerProps {
  place: string
  kind: MediaKind
  src: string
  name: string
  chat?: boolean
  preload: "metadata" | "none"
  play?: boolean
  onError: (event: SyntheticEvent<HTMLMediaElement>) => void
}

function Player(props: PlayerProps) {
  const { src, name, kind, chat } = props
  const [body, setBody] = useState<HTMLElement | null>(null)
  if (!src.startsWith(RELAY_MEDIA)) return <MediaElement {...props} />
  return (
    <>
      {body && createPortal(<MediaElement {...props} />, body)}
      <iframe
        src={`${RELAY_MEDIA}frame`}
        title={name}
        allow="autoplay; fullscreen; picture-in-picture"
        className={kind === "audio" ? s.MEDIA_FRAME_AUDIO : chat ? s.MEDIA_VIDEO_CHAT : s.MEDIA_FRAME}
        onLoad={({ currentTarget: { contentDocument: page } }) => {
          if (page) page.documentElement.style.colorScheme = getComputedStyle(document.documentElement).colorScheme
          setBody(page?.body ?? null)
        }}
      />
    </>
  )
}

function MediaElement(props: PlayerProps) {
  const { place, kind, src, name, chat, preload, play, onError } = props
  const from = useRef<Left>(undefined)
  const own = useRef<HTMLVideoElement>(null)
  useLayoutEffect(() => {
    const media = own.current
    if (!media) return
    const was = left.get(place)
    from.current = was
    if (was) {
      media.muted = was.muted
      media.volume = was.volume
      media.autoplay ||= was.playing && Date.now() - was.at < RESUME_MS
    }
    return () => {
      const { currentTime: time, paused, ended, muted, volume } = media
      if (time > 0) left.set(place, { time, playing: !paused && !ended, at: Date.now(), muted, volume })
    }
  }, [place])
  const shared = {
    ref: own,
    src,
    preload,
    controls: true,
    autoPlay: play,
    controlsList: src.startsWith(RELAY_MEDIA) ? "nodownload" : undefined,
    "aria-label": name,
    onError,
    onLoadedMetadata: ({ currentTarget: media }: SyntheticEvent<HTMLMediaElement>) => {
      const time = from.current?.time ?? 0
      if (time > 0 && time < media.duration) media.currentTime = time
    },
  }
  return kind === "audio" ? (
    <audio {...shared} className={s.MEDIA_AUDIO} />
  ) : (
    <video {...shared} playsInline className={chat ? s.MEDIA_VIDEO_CHAT : s.MEDIA_VIDEO} />
  )
}

async function open(
  client: MediaClient,
  taskId: string,
  path: string,
  early?: (file: MediaReply) => void,
): Promise<MediaReply> {
  const file = await client.request<MediaReply>("media.open", { taskId, path })
  if (file.relaySpent) throw new BridgeRequestError("RELAY_MEDIA_SPENT", "")
  if (!relayed) return file
  const wait = window.setTimeout(() => early?.(file), PAGE_WAIT_MS)
  const page = await relayMediaPage()
  window.clearTimeout(wait)
  if (!page) return file
  const [address, version = ""] = file.url.split("?")
  return { ...file, url: `${RELAY_MEDIA}${page}/${address?.split("/")[2]}?${version}` }
}

const costText = (size: number, share: number, streams: boolean): string => {
  const known = { size: sizeText(size), percent: Math.round(share * 100) }
  if (share < COSTLY) return t("artifact.mediaLoad", known)
  return t(streams ? "artifact.mediaPlayCost" : "artifact.mediaLoadCost", known)
}

export function LocalMedia({
  client,
  source: { taskId, path },
  kind,
  fallback,
  reloadAt,
}: { client: MediaClient; source: FileSource; kind: MediaKind; fallback?: ReactNode; reloadAt?: string }) {
  useLocale()
  const chat = fallback !== undefined
  const name = path.slice(path.lastIndexOf("/") + 1)
  const place = `${taskId}\0${path}`
  const [load, setLoad] = useState<Load>({ kind: "asking" })
  const [share, setShare] = useState(0)
  const turn = useRef(0)
  const stopped = useRef<AbortController | null>(null)
  const renewed = useRef(Number.NEGATIVE_INFINITY)
  const cutAt = useRef(0)
  const seen = useRef(reloadAt)
  const held = load.kind === "failed" || load.kind === "ready" ? load : null
  const playable = load.kind === "ready"
  const lost = held?.lost === true

  const ask = useCallback(
    (quiet?: boolean) => {
      const mine = ++turn.current
      const show = (next: Load) => mine === turn.current && setLoad(next)
      if (quiet !== true) setLoad({ kind: "asking" })
      const tap = ({ size, relayShare = 0 }: MediaReply, url?: string) => {
        setShare(relayShare)
        show({ kind: "tap", size, url })
      }
      open(client, taskId, path, (file) => file.size <= MAX_DOWNLOAD && tap(file)).then(
        (file) => {
          if (mine !== turn.current) return
          if (!chat) fileShown(taskId, path, file.version)
          const streams = file.url.startsWith(RELAY_MEDIA)
          if (relayed && !streams) return tap(file)
          if (streams && (file.relayShare ?? 0) >= COSTLY && !left.has(place)) return tap(file, file.url)
          show({ kind: "ready", url: file.url, size: file.size, read: mine })
        },
        (err) => {
          if (mine !== turn.current) return
          if (!chat && isGone(err)) fileShown(taskId, path, null)
          const failed = failure(err)
          const { lost, away } = failed
          setLoad((now) => (now.kind === "ready" && (lost || away) ? { ...now, lost, away } : failed))
        },
      )
    },
    [client, taskId, path, place, chat],
  )
  useEffect(() => {
    ask()
    return () => {
      turn.current++
      stopped.current?.abort()
    }
  }, [ask])
  useEffect(() => {
    if (seen.current === reloadAt) return
    seen.current = reloadAt
    stopped.current?.abort()
    cutAt.current = 0
    renewed.current = Number.NEGATIVE_INFINITY
    ask(true)
  }, [reloadAt, ask])
  useEffect(() => (lost ? client.onOpen(() => ask(playable)) : undefined), [client, lost, playable, ask])
  useMachineRetry(held?.away === true && held, () => ask(true))
  useOpenedAgain(taskId, path, !chat && load.kind === "failed" && ask)
  const url = load.kind === "ready" || load.kind === "failed" ? load.url : undefined
  const blob = url?.startsWith("blob:") ? url : null
  useEffect(() => () => void (blob && URL.revokeObjectURL(blob)), [blob])

  const download = async (size: number) => {
    turn.current++
    const stop = new AbortController()
    stopped.current = stop
    setLoad({ kind: "loading", size, part: 0 })
    try {
      const file = await readFileParts(
        client,
        { taskId, path },
        {
          maxBytes: MAX_DOWNLOAD,
          signal: stop.signal,
          onProgress: (read, total) => setLoad({ kind: "loading", size, part: read / total }),
        },
      )
      if (!file.whole) throw new Error(t("artifact.mediaTooLarge", { size: sizeText(file.size) }))
      setLoad({ kind: "ready", size, url: URL.createObjectURL(new Blob([file.bytes], { type: file.mime })) })
    } catch (err) {
      if (!stop.signal.aborted) setLoad(failure(err))
    }
  }

  const onError = async (
    { currentTarget: media }: SyntheticEvent<HTMLMediaElement>,
    { url, size, play: pressed }: Ready,
  ) => {
    const play = pressed && media.currentTime === 0
    const cut = media.error?.code === MediaError.MEDIA_ERR_NETWORK
    const mine = ++turn.current
    const show = (next: Load) => mine === turn.current && setLoad(next)
    const streamed = relayed && !blob
    const text = t(cut ? "artifact.mediaCut" : "artifact.mediaUnplayable")
    const cannot: Load =
      streamed && size <= MAX_DOWNLOAD
        ? { kind: "tap", size }
        : { kind: "failed", text, url: streamed ? undefined : url }
    if (blob) return show(cannot)
    try {
      const now = await open(client, taskId, path)
      const again = Date.now()
      if (now.url !== url) {
        if (again - renewed.current < RENEW_EVERY_MS) return show(cannot)
        renewed.current = again
        return show({ kind: "ready", url: now.url, size: now.size, play })
      }
      if (!(cut || url.startsWith(RELAY_MEDIA)) || again - cutAt.current < CUT_AGAIN_MS) return show(cannot)
      cutAt.current = again
      show({ kind: "ready", url, size, play, again })
    } catch (err) {
      show(failure(err))
    }
  }

  const press =
    ({ url, size }: { url?: string; size: number }) =>
    () => {
      fileByHand(path)
      if (url) setLoad({ kind: "ready", url, size, play: true })
      else void download(size)
    }

  if (chat && load.kind === "failed" && !load.url && !load.stays) return fallback
  const box = kind === "video" ? (chat ? s.MEDIA_BOX_CHAT : s.MEDIA_BOX) : s.MEDIA_BOX_AUDIO
  const body = () => {
    switch (load.kind) {
      case "asking":
        return <span className={box} aria-busy="true" />
      case "tap":
        return load.size > MAX_DOWNLOAD && !load.url ? (
          <span className={box}>{t("artifact.mediaTooLarge", { size: sizeText(load.size) })}</span>
        ) : (
          <Button variant="row" className={`${box} ${s.MEDIA_BOX_PRESS}`} onClick={press(load)}>
            <Icon name="play" size="md" />
            <span className="min-w-0 text-balance whitespace-normal">{costText(load.size, share, !!load.url)}</span>
          </Button>
        )
      case "loading":
        return (
          <span className={box}>
            <output>{t("artifact.mediaLoading", { percent: Math.floor(load.part * 100) })}</output>
            <Button
              variant="link"
              onClick={() => {
                stopped.current?.abort()
                setLoad({ kind: "tap", size: load.size })
              }}
            >
              {t("artifact.mediaStop")}
            </Button>
          </span>
        )
      case "ready":
        return (
          <Player
            key={`${load.url} ${load.again} ${load.read}`}
            place={place}
            kind={kind}
            src={load.url}
            name={name}
            chat={chat}
            preload={!blob && (isTouch() || (relayed && chat)) ? "none" : "metadata"}
            play={blob !== null || load.play}
            onError={(event) => void onError(event, load)}
          />
        )
      case "failed":
        return (
          <span className={box}>
            <ErrorLine as="span">{load.text}</ErrorLine>
            <span className="flex gap-3">
              <Button
                variant="link"
                onClick={() => {
                  fileByHand(path)
                  ask()
                }}
              >
                {t("transcript.retry")}
              </Button>
              {load.url && (
                <a className="text-primary underline" href={load.url} download={name}>
                  {t("artifact.mediaSave")}
                </a>
              )}
            </span>
          </span>
        )
    }
  }
  return (
    <span className={chat ? s.MEDIA_CHAT : s.MEDIA_PAGE} data-media={load.kind}>
      {body()}
      {fallback}
    </span>
  )
}

export function ExternalMedia({ src, kind, fallback }: { src: string; kind: MediaKind; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false)
  if (failed || relayed) return fallback
  return (
    <span className={s.MEDIA_CHAT} data-media="external">
      <Player place={src} kind={kind} src={src} name={src} chat preload="none" onError={() => setFailed(true)} />
      {fallback}
    </span>
  )
}
