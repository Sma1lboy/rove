import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { useEffect, useMemo, useState } from "react"
import { requireChunk } from "../../lib/chunk-load.ts"
import * as s from "../../ui/chat/transcript.ts"

type Draw = typeof import("./tex.ts").texHtml
let loaded: Draw | null = null

function useTex(): Draw | null {
  const [draw, setDraw] = useState<Draw | null>(() => loaded)
  useEffect(() => {
    if (draw) return
    let live = true
    requireChunk(import("./tex.ts")).then(
      (m) => {
        loaded = m.texHtml
        if (live) setDraw(() => m.texHtml)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [draw])
  return draw
}

/**
 * A drawn formula copies and quotes as the LaTeX it was written in: the drawing cannot be selected,
 * and the source next to it, too small to see, can.
 */
export function Tex({ source, raw, display }: { source: string; raw: string; display: boolean }) {
  const draw = useTex()
  const html = useMemo(() => draw?.(source, display) ?? null, [draw, source, display])
  if (html === null) return <span className="whitespace-pre-wrap">{raw}</span>
  return (
    <>
      <span className={display ? s.MD_TEX_SOURCE_BLOCK : s.MD_TEX_SOURCE}>{raw}</span>
      <span
        className={cn("select-none", display && s.MD_TEX_BLOCK)}
        // KaTeX escapes what it is given and `trust` is off
        // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX's own markup
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </>
  )
}
