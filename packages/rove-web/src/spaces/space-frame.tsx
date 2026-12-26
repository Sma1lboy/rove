import { spaceErrorOf } from "@sma1lboy/rove-mod-sdk/contract"
import { useEffect, useRef, useState } from "react"
import { textOf } from "../artifacts/artifact.ts"
import { type FileReply, bundlePage, pageSaid } from "../artifacts/page-bundle.ts"
import { ARTIFACT_PAGE } from "../artifacts/page-view.tsx"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import type { Place } from "../lib/kept/scroll-hold.ts"
import { SANDBOX_FRAME, tellFrame, useFrameLoad, useFrameMessages, useKeepFocus } from "../lib/sandbox-frame.ts"
import { SPACE_FRAME } from "../ui/pages/spaces.ts"
import { spaceDocument, takePort } from "./channel.ts"
import { SPACE_PAGE_API } from "./page-api.ts"
import type { AttachedPage, LiveSpace } from "./space-live.ts"
import { themeNow } from "./space-theme.ts"

const SETTLE_MS = 700
const LOAD_MS = 8_000

const codeOf = (err: unknown): string | undefined => (err instanceof BridgeRequestError ? err.code : undefined)
const saidBySpace = (err: unknown): boolean => spaceErrorOf({ data: { code: codeOf(err) } }) !== null

function whenBack(client: BridgeClient, err: unknown, go: () => void): () => void {
  let now = codeOf(err) === "NOT_CONNECTED"
  const offs = [client.on("space.again", go), client.onOpen(() => now && go())]
  now = true
  return () => {
    for (const off of offs) off()
  }
}

export interface Loaded {
  readonly ok: boolean
  readonly errors: readonly string[]
}

export function SpaceFrame(props: {
  client: BridgeClient
  live: LiveSpace
  title: string
  version: number
  seen: boolean
  leaving: boolean
  place?: Place | null
  onLoaded: (loaded: Loaded) => void
  onUnsupported: (why: "old" | "cut") => void
  onOpen: (target: string) => void
  onRun: (job: string, params: Readonly<Record<string, unknown>>) => Promise<unknown>
  onTyping?: () => void
  onPlace?: (place: Place) => void
}) {
  const { client, live, version, seen, leaving } = props
  const frame = useRef<HTMLIFrameElement>(null)
  const latest = useRef(props)
  latest.current = props
  const page = useRef<AttachedPage | null>(null)
  const errors = useRef<string[]>([])
  const judged = useRef(false)
  const timer = useRef(0)
  const [html, setHtml] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { attempt: frameTry, missing, onLoad } = useFrameLoad(ARTIFACT_PAGE, ready)

  const judge = (): void => {
    window.clearTimeout(timer.current)
    if (judged.current) return
    judged.current = true
    latest.current.onLoaded({ ok: errors.current.length === 0, errors: errors.current })
  }
  const failed = (message: string): void => {
    if (judged.current) return
    errors.current.push(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(judge, SETTLE_MS)
  }
  const acts = useRef({ judge, failed })
  acts.current = { judge, failed }

  // biome-ignore lint/correctness/useExhaustiveDependencies: another attempt is the trigger
  useEffect(() => {
    let mine = true
    let off = () => {}
    const read = (path: string) => client.request<FileReply>("space.file", { space: live.space, version, path })
    read("index.html")
      .then((index) =>
        bundlePage(textOf(index.base64), "index.html", (path) =>
          read(path).catch((err: unknown) => {
            if (saidBySpace(err)) return null
            throw err
          }),
        ),
      )
      .then(
        (bundle) => mine && setHtml(bundle.html),
        (err: Error) => {
          if (!mine) return
          if (saidBySpace(err)) acts.current.failed(err.message)
          else off = whenBack(client, err, () => setAttempt((tries) => tries + 1))
        },
      )
    return () => {
      mine = false
      off()
      window.clearTimeout(timer.current)
    }
  }, [client, live, version, attempt])

  useKeepFocus(frame)
  useFrameMessages(frame, (data) => {
    const said = pageSaid(data, location.origin)
    if (!said) return
    if (said.ready) setReady(true)
    if (said.refused && !page.current) latest.current.onUnsupported("old")
    if (said.place) latest.current.onPlace?.(said.place)
  })
  useEffect(() => {
    if (missing) latest.current.onUnsupported("cut")
  }, [missing])

  useEffect(() => {
    const el = frame.current
    if (!el || !ready || html === null) return
    const now = () => latest.current
    const stop = takePort(el, (port) => {
      page.current = live.attach(
        port,
        {
          theme: themeNow,
          open: (target) => now().onOpen(target),
          run: (job, params) => now().onRun(job, params),
          typing: () => now().onTyping?.(),
          failed: (message) => acts.current.failed(message),
          loaded: () => {
            window.clearTimeout(timer.current)
            timer.current = window.setTimeout(() => acts.current.judge(), SETTLE_MS)
          },
        },
        !now().seen,
      )
    })
    const theme = themeNow()
    tellFrame(frame, {
      rove: "page",
      html: spaceDocument(html, theme, location.origin, SPACE_PAGE_API),
      scheme: theme.mode,
      place: now().place ?? {},
    })
    const limit = () => {
      timer.current = window.setTimeout(
        () => (live.opened ? acts.current.failed("the page did not finish loading") : limit()),
        LOAD_MS,
      )
    }
    limit()
    return () => {
      stop()
      page.current?.stop()
      page.current = null
    }
  }, [ready, html, live])

  useEffect(() => {
    if (seen) page.current?.release()
  }, [seen])

  return (
    <iframe
      key={frameTry}
      ref={frame}
      title={props.title}
      {...SANDBOX_FRAME}
      src={ARTIFACT_PAGE}
      onLoad={onLoad}
      inert={!seen}
      aria-hidden={!seen}
      data-space-version={version}
      data-space-seen={seen ? "" : undefined}
      className={`${SPACE_FRAME} ${seen || leaving ? "" : "pointer-events-none opacity-0"}`}
    />
  )
}
