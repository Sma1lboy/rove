import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { SANDBOX_FRAME, tellFrame, useFrameMessages, useKeepFocus } from "../lib/sandbox-frame.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { useMode } from "../sessions/task-colors.ts"
import { ARTIFACT_FRAME, ARTIFACT_NOTE } from "../ui/shell/panel.ts"
import { readArtifactScroll, writeArtifactScroll } from "./artifact-scroll.ts"
import { HTML_POLICY, htmlDocument } from "./artifact.ts"
import { type FileReply, NAMES_SHOWN, type PageBundle, bundlePage, notLoadedNames, pageSaid } from "./page-bundle.ts"

export const ARTIFACT_PAGE = "/artifact-frame.html"
const READY_WAIT_MS = 1_000
const MAX_BLOCKED = 20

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
  const frame = useRef<HTMLIFrameElement>(null)
  const [bundle, setBundle] = useState<PageBundle | null>(null)
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  const [scriptsOff, setScriptsOff] = useState(false)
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

  useKeepFocus(frame)
  useFrameMessages(frame, (data) => {
    const said = pageSaid(data, location.origin)
    if (!said) return
    if (said.ready) setReady(true)
    if (said.shown) setShown(true)
    if (said.refused) setScriptsOff(true)
    if (said.scroll !== null) writeArtifactScroll(scrollKey, said.scroll)
    const uri = said.blocked
    if (uri) setBlocked((prev) => (prev.includes(uri) || prev.length >= MAX_BLOCKED ? prev : [...prev, uri]))
  })

  useEffect(() => {
    if (!ready || !bundle || scriptsOff) return
    setBlocked([])
    const html = htmlDocument(bundle.html, mode)
    tellFrame(frame, { rove: "page", html, scheme: mode, scroll: readArtifactScroll(scrollKey) })
  }, [ready, bundle, scriptsOff, mode, scrollKey])

  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (!loaded || ready) return
    const timer = setTimeout(() => setScriptsOff(true), READY_WAIT_MS)
    return () => clearTimeout(timer)
  }, [loaded, ready])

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
          key="live"
          ref={frame}
          title={path}
          {...SANDBOX_FRAME}
          src={ARTIFACT_PAGE}
          onLoad={() => setLoaded(true)}
          className={`${ARTIFACT_FRAME} ${shown ? staleClass(stale) : "opacity-0"}`}
        />
      )}
    </>
  )
}
