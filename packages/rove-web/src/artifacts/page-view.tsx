import {
  Fragment,
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { linkFile } from "../browser/preview/frame-link.ts"
import { t } from "../i18n/index.ts"
import {
  SANDBOX_FRAME,
  framePage,
  tellFrame,
  useFrameLoad,
  useFrameMessages,
  useKeepFocus,
} from "../lib/sandbox-frame.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { useMode } from "../sessions/task-colors.ts"
import { ARTIFACT_FRAME, ARTIFACT_NOTE, BROWSER_STAGE } from "../ui/shell/panel.ts"
import { readArtifactPlace, readArtifactScroll, writeArtifactPlace } from "./artifact-scroll.ts"
import { HTML_POLICY, htmlDocument } from "./artifact.ts"
import { type FileReply, NAMES_SHOWN, type PageBundle, bundlePage, notLoadedNames, pageSaid } from "./page-bundle.ts"

export const ARTIFACT_PAGE = framePage("artifact-frame.html")
const MAX_BLOCKED = 20

export const PageMarkup = createContext<{
  readonly stage: RefObject<HTMLDivElement | null>
  readonly frame: RefObject<HTMLIFrameElement | null>
  readonly over: ReactNode
} | null>(null)

export function PageView(props: {
  model: AppModel
  taskId: string
  path: string
  source: string
  stale: boolean
  reloadAt: string
  onRead: (page: PageBundle) => void
}) {
  const { model, taskId, path, source, stale, reloadAt, onRead } = props
  const mode = useMode()
  const scrollKey = `${taskId}\0${path}`
  const own = useRef<HTMLIFrameElement>(null)
  const markup = useContext(PageMarkup)
  const frame = markup?.frame ?? own
  const link = useRef<ReturnType<typeof linkFile> | null>(null)
  const [bundle, setBundle] = useState<PageBundle | null>(null)
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  const [refused, setRefused] = useState(false)
  const { attempt, missing, onLoad } = useFrameLoad(ARTIFACT_PAGE, ready)
  const scriptsOff = refused || missing
  const [blocked, setBlocked] = useState<readonly string[]>([])

  const reading = useRef<{ readonly source: string; again: boolean } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadAt re-reads the files beside the page.
  useEffect(() => {
    if (reading.current?.source === source) {
      reading.current.again = true
      return
    }
    const mine = { source, again: false }
    reading.current = mine
    const read = (rel: string) => model.client.request<FileReply>("file.read", { taskId, path: rel }).catch(() => null)
    const run = async (): Promise<void> => {
      const next = await bundlePage(source, path, read)
      if (reading.current !== mine) return
      onRead(next)
      setBundle((prev) =>
        prev?.html === next.html && prev.notLoaded.join("\0") === next.notLoaded.join("\0") ? prev : next,
      )
      if (!mine.again) {
        reading.current = null
        return
      }
      mine.again = false
      await run()
    }
    void run()
  }, [model, taskId, path, source, reloadAt, onRead])
  useEffect(
    () => () => {
      reading.current = null
    },
    [],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: another attempt is another frame
  useLayoutEffect(() => {
    if (!markup || scriptsOff || !frame.current) return
    const made = linkFile(frame.current)
    link.current = made
    return () => {
      link.current = null
      made.stop()
    }
  }, [attempt, scriptsOff, frame, markup !== null])

  useKeepFocus(frame)
  useFrameMessages(frame, (data) => {
    const said = pageSaid(data, location.origin)
    if (!said) return
    if (said.ready) setReady(true)
    if (said.shown) {
      setShown(true)
      link.current?.shown()
    }
    if (said.refused) setRefused(true)
    if (said.place) writeArtifactPlace(scrollKey, said.place)
    const uri = said.blocked
    if (uri) setBlocked((prev) => (prev.includes(uri) || prev.length >= MAX_BLOCKED ? prev : [...prev, uri]))
  })

  useEffect(() => {
    if (!ready || !bundle || scriptsOff) return
    setBlocked([])
    const html = htmlDocument(bundle.html, mode)
    tellFrame(frame, {
      rove: "page",
      html,
      scheme: mode,
      scroll: readArtifactScroll(scrollKey),
      place: readArtifactPlace(scrollKey),
    })
  }, [ready, bundle, scriptsOff, mode, scrollKey, frame])

  const names = notLoadedNames(bundle?.notLoaded ?? [], blocked)
  const listed = names.slice(0, NAMES_SHOWN).join(", ")
  const rest = names.length - NAMES_SHOWN
  return (
    <>
      {scriptsOff && <p className={ARTIFACT_NOTE}>{t("artifact.scriptsOff")}</p>}
      {names.length > 0 && (
        <p aria-live="polite" className={ARTIFACT_NOTE} title={names.join("\n")}>
          {fill(t("artifact.notLoaded"), { files: rest > 0 ? `${listed} +${rest}` : listed })}
        </p>
      )}
      <div ref={markup?.stage} className={BROWSER_STAGE}>
        {scriptsOff ? (
          <iframe
            key="static"
            title={path}
            sandbox=""
            srcDoc={bundle ? htmlDocument(bundle.html, mode, HTML_POLICY) : undefined}
            className={ARTIFACT_FRAME}
          />
        ) : (
          <iframe
            key={`live-${attempt}`}
            ref={frame}
            title={path}
            {...SANDBOX_FRAME}
            src={ARTIFACT_PAGE}
            onLoad={onLoad}
            className={`${ARTIFACT_FRAME} ${shown ? (stale ? "opacity-50 select-none" : "") : "opacity-0"}`}
          />
        )}
        <Fragment key={attempt}>{markup?.over}</Fragment>
      </div>
    </>
  )
}
