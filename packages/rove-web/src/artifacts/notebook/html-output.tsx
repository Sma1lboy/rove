import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import { t } from "../../i18n/index.ts"
import { SANDBOX_FRAME, tellFrame, useFrameLoad, useFrameMessages, useKeepFocus } from "../../lib/sandbox-frame.ts"
import { fill } from "../../mods/pages-kit.ts"
import { useMode } from "../../sessions/task-colors.ts"
import { NOTEBOOK_FRAME } from "../../ui/shell/notebook.ts"
import { ARTIFACT_NOTE } from "../../ui/shell/panel.ts"
import { HTML_POLICY, htmlDocument } from "../artifact.ts"
import { NAMES_SHOWN, notLoadedNames, pageSaid } from "../page-bundle.ts"
import { ARTIFACT_PAGE } from "../page-view.tsx"
import { useNear } from "./near.ts"
import { outputPage, saidHeight } from "./output-page.ts"

const FIRST_HEIGHT = 160
const STATIC_HEIGHT = 288
const MAX_BLOCKED = 20

interface Props {
  readonly html: string
  readonly setups: readonly string[]
  readonly title: string
}

export function HtmlOutput(props: Props) {
  const box = useRef<HTMLDivElement>(null)
  const near = useNear(box, { margin: 1500, stay: false })
  const [height, setHeight] = useState(FIRST_HEIGHT)
  return (
    <div ref={box} style={near ? undefined : { height }}>
      {near && <OutputFrame {...props} height={height} onHeight={setHeight} />}
    </div>
  )
}

function OutputFrame({
  html,
  setups,
  title,
  height,
  onHeight,
}: Props & { height: number; onHeight: (height: number) => void }) {
  const mode = useMode()
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  const [refused, setRefused] = useState(false)
  const [blocked, setBlocked] = useState<readonly string[]>([])
  const { attempt, missing, onLoad } = useFrameLoad(ARTIFACT_PAGE, ready)
  const scriptsOff = refused || missing
  const page = useMemo(() => {
    const ink = getComputedStyle(document.body).color
    return htmlDocument(outputPage(html, setups, ink), mode)
  }, [html, setups, mode])

  useKeepFocus(frame)
  useFrameMessages(frame, (data) => {
    const said = pageSaid(data, location.origin)
    if (!said) return
    if (said.ready) setReady(true)
    if (said.shown) setShown(true)
    if (said.refused) setRefused(true)
    const tall = saidHeight(data)
    if (tall !== null) onHeight(tall)
    const uri = said.blocked
    if (uri) setBlocked((prev) => (prev.includes(uri) || prev.length >= MAX_BLOCKED ? prev : [...prev, uri]))
  })
  useEffect(() => {
    if (ready && !scriptsOff) tellFrame(frame, { rove: "page", html: page, scheme: mode, scroll: 0, place: {} })
  }, [ready, scriptsOff, page, mode])

  const names = notLoadedNames(blocked)
  const rest = names.length - NAMES_SHOWN
  const listed = names.slice(0, NAMES_SHOWN).join(", ")
  return (
    <>
      {scriptsOff ? (
        <iframe
          title={title}
          sandbox=""
          srcDoc={htmlDocument(outputPage(html, [], "canvastext"), mode, HTML_POLICY)}
          className={NOTEBOOK_FRAME}
          style={{ height: STATIC_HEIGHT }}
        />
      ) : (
        <iframe
          key={attempt}
          ref={frame}
          title={title}
          {...SANDBOX_FRAME}
          src={ARTIFACT_PAGE}
          onLoad={onLoad}
          className={`${NOTEBOOK_FRAME} transition-opacity duration-150 motion-reduce:transition-none ${shown ? "" : "opacity-0"}`}
          style={{ height }}
        />
      )}
      {scriptsOff && <p className={cn(ARTIFACT_NOTE, "px-0")}>{t("artifact.scriptsOff")}</p>}
      {names.length > 0 && (
        <p className={cn(ARTIFACT_NOTE, "px-0")} title={names.join("\n")}>
          {fill(t("artifact.notLoaded"), { files: rest > 0 ? `${listed} +${rest}` : listed })}
        </p>
      )}
    </>
  )
}
