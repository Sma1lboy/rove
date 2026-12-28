/** The KaTeX chunk: loaded by the first formula on screen, never before. */
import katex from "katex"
import "katex/dist/katex.min.css"
import { TEX_OPTIONS } from "../../lib/tex-options.ts"

/** `null` for a formula KaTeX cannot read: it stays as typed. */
export function texHtml(source: string, display: boolean): string | null {
  try {
    return katex.renderToString(source, { ...TEX_OPTIONS, displayMode: display, throwOnError: true })
  } catch {
    return null
  }
}
