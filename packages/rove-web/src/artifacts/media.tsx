import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, type SyntheticEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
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
}

type Load =
  | { readonly kind: "asking" }
  | { readonly kind: "tap"; readonly size: number }
  | { readonly kind: "loading"; readonly size: number; readonly part: number }
  | {
      readonly kind: "ready"
      readonly url: string
      readonly read?: number
      readonly again?: boolean
      readonly lost?: boolean
      readonly away?: boolean
    }
  | {
      readonly kind: "failed"
      readonly text: string
      readonly url?: string
      readonly lost?: boolean
      readonly away?: boolean
    }

const failure = (err: unknown): Extract<Load, { kind: "failed" }> => ({
  kind: "failed",
  text: readFailure(err),
  lost: err instanceof BridgeRequestError && err.code === "NOT_CONNECTED",
  away: isMachineAway(err),
})

const RESUME_MS = 3_000
const RENEW_EVERY_MS = 5_000
interface Left {
  readonly time: number
  readonly playing: boolean
  readonly at: number
  readonly muted: boolean
  readonly volume: number
}
const left = new Map<string, Left>()

function Player(props: {
  place: string
  kind: MediaKind
  src: string
  name: string
  chat?: boolean
  preload: "metadata" | "none"
  play?: boolean
  onError: (event: SyntheticEvent<HTMLMediaElement>) => void
}) {
  const { place, kind, src, name, chat, preload, play, onError } = props
  const from = useRef<Left>(undefined)
  const box = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const media = box.current?.querySelector<HTMLMediaElement>("video, audio")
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
    src,
    preload,
    controls: true,
    autoPlay: play,
    "aria-label": name,
    onError,
    onLoadedMetadata: ({ currentTarget: media }: SyntheticEvent<HTMLMediaElement>) => {
      const time = from.current?.time ?? 0
      if (time > 0 && time < media.duration) media.currentTime = time
    },
  }
  return (
    <span ref={box} className="contents">
      {kind === "audio" ? (
        <audio {...shared} className={s.MEDIA_AUDIO} />
      ) : (
        <video {...shared} playsInline className={chat ? s.MEDIA_VIDEO_CHAT : s.MEDIA_VIDEO} />
      )}
    </span>
  )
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
  const [load, setLoad] = useState<Load>({ kind: "asking" })
  const turn = useRef(0)
  const stopped = useRef<AbortController | null>(null)
  const cuts = useRef(0)
  const renewed = useRef(Number.NEGATIVE_INFINITY)
  const seen = useRef(reloadAt)
  const held = load.kind === "failed" || load.kind === "ready" ? load : null
  const playable = load.kind === "ready"
  const lost = held?.lost === true

  const ask = useCallback(
    (quiet?: boolean) => {
      const mine = ++turn.current
      const show = (next: Load) => mine === turn.current && setLoad(next)
      if (quiet !== true) setLoad({ kind: "asking" })
      client.request<MediaReply>("media.open", { taskId, path }).then(
        ({ url, size, version }) => {
          if (mine === turn.current && !chat) fileShown(taskId, path, version)
          show(relayed ? { kind: "tap", size } : { kind: "ready", url, read: mine })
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
    [client, taskId, path, chat],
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
    cuts.current = 0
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
      setLoad({ kind: "ready", url: URL.createObjectURL(new Blob([file.bytes], { type: file.mime })) })
    } catch (err) {
      if (!stop.signal.aborted) setLoad(failure(err))
    }
  }

  const onError = async (event: SyntheticEvent<HTMLMediaElement>, url: string) => {
    const cut = event.currentTarget.error?.code === MediaError.MEDIA_ERR_NETWORK
    const mine = ++turn.current
    const show = (next: Load) => mine === turn.current && setLoad(next)
    const cannot = { kind: "failed", text: t(cut ? "artifact.mediaCut" : "artifact.mediaUnplayable"), url } as const
    if (blob) return show(cannot)
    try {
      const { url: now } = await client.request<MediaReply>("media.open", { taskId, path })
      if (now !== url && Date.now() - renewed.current > RENEW_EVERY_MS) {
        renewed.current = Date.now()
        show({ kind: "ready", url: now })
      } else if (now === url && cut && cuts.current++ === 0) show({ kind: "ready", url, again: true })
      else show(cannot)
    } catch (err) {
      show(failure(err))
    }
  }

  if (chat && load.kind === "failed" && !load.url) return fallback
  const box = kind === "video" ? (chat ? s.MEDIA_BOX_CHAT : s.MEDIA_BOX) : s.MEDIA_BOX_AUDIO
  const body = () => {
    switch (load.kind) {
      case "asking":
        return <span className={box} aria-busy="true" />
      case "tap":
        return load.size > MAX_DOWNLOAD ? (
          <span className={box}>{t("artifact.mediaTooLarge", { size: sizeText(load.size) })}</span>
        ) : (
          <Button
            variant="row"
            className={`${box} ${s.MEDIA_BOX_PRESS}`}
            onClick={() => {
              fileByHand(path)
              void download(load.size)
            }}
          >
            <Icon name="play" size="md" />
            <span className="max-w-full truncate">{t("artifact.mediaLoad", { size: sizeText(load.size) })}</span>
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
            place={`${taskId}\0${path}`}
            kind={kind}
            src={load.url}
            name={name}
            chat={chat}
            preload={isTouch() && !blob ? "none" : "metadata"}
            play={blob !== null}
            onError={(event) => void onError(event, load.url)}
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
