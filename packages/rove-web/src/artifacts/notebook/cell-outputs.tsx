import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type CSSProperties, Suspense, lazy, memo, useMemo, useState } from "react"
import { t } from "../../i18n/index.ts"
import { requireChunk } from "../../lib/chunk-load.ts"
import { NOTEBOOK_TEXT } from "../../ui/shell/notebook.ts"
import { megabytes } from "../read-failure.ts"
import { type AnsiPiece, ansiPieces } from "./ansi.ts"
import { HtmlOutput } from "./html-output.tsx"
import type { CellSource } from "./notebook-markdown.tsx"
import type { Output } from "./notebook-parse.ts"
import { PictureButton } from "./picture-button.tsx"

const markdownChunk = import("./notebook-markdown.tsx")
markdownChunk.catch(() => {})
export const NotebookMarkdown = lazy(() => requireChunk(markdownChunk).then((m) => ({ default: m.NotebookMarkdown })))

const FIRST_SHOWN = 100_000
const INK = [
  "text-muted-foreground",
  "text-destructive",
  "text-success",
  "text-warning",
  "text-syntax-function",
  "text-syntax-keyword",
  "text-syntax-type",
  "text-foreground",
]
const FILL = [
  "bg-secondary",
  "bg-destructive/25",
  "bg-success/25",
  "bg-warning/25",
  "bg-syntax-function/25",
  "bg-syntax-keyword/25",
  "bg-syntax-type/25",
  "bg-accent",
]
const soft = (colour: string, share: number) => `color-mix(in srgb, ${colour} ${share}%, var(--ink))`

function lookOf({ ink, fill, bold, italic, underline }: AnsiPiece): { className: string; style?: CSSProperties } {
  const className = [
    typeof ink === "number" ? INK[ink % 8] : "",
    typeof fill === "number" ? FILL[fill % 8] : "",
    bold ? "font-semibold" : "",
    italic ? "italic" : "",
    underline ? "underline" : "",
  ]
    .filter(Boolean)
    .join(" ")
  const color = typeof ink === "string" ? soft(ink, 65) : undefined
  const backgroundColor = typeof fill === "string" ? `color-mix(in srgb, ${fill} 30%, transparent)` : undefined
  return color || backgroundColor ? { className, style: { color, backgroundColor } } : { className }
}

const TextOutput = memo(function TextOutput({ text, error }: { text: string; error: boolean }) {
  const [all, setAll] = useState(false)
  const cut = !all && text.length > FIRST_SHOWN
  const pieces = useMemo(() => ansiPieces(cut ? text.slice(0, FIRST_SHOWN) : text), [text, cut])
  return (
    <div className={error ? "border-l-2 border-destructive/60 pl-2.5" : undefined}>
      <pre className={NOTEBOOK_TEXT}>
        {pieces.map((piece, i) => {
          const look = lookOf(piece)
          return look.className || look.style ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: pieces never move within one output
            <span key={i} {...look}>
              {piece.text}
            </span>
          ) : (
            piece.text
          )
        })}
      </pre>
      {cut && (
        <Button variant="link" onClick={() => setAll(true)}>
          {t("notebook.showAll", { size: megabytes(text.length) })}
        </Button>
      )}
    </div>
  )
})

export function CellOutput(props: {
  output: Output
  near: boolean
  number: number
  setups: readonly string[]
  from: CellSource
}) {
  const { output, near, setups, from } = props
  const title = t("notebook.output", { n: props.number })
  const before = output.kind === "html" ? output.setups : 0
  const needed = useMemo(() => setups.slice(0, before), [setups, before])
  if (output.kind === "text") return <TextOutput text={output.text} error={output.error} />
  if (output.kind === "html") return <HtmlOutput html={output.html} setups={needed} title={title} />
  if (output.kind === "unknown")
    return (
      <p className="m-0 font-sans text-meta text-subtle-foreground">{t("notebook.unknown", { type: output.mime })}</p>
    )
  if (output.kind === "markdown") {
    const plain = <pre className="m-0 font-mono text-meta whitespace-pre-wrap wrap-anywhere">{output.text}</pre>
    if (!near) return plain
    return (
      <Suspense fallback={plain}>
        <NotebookMarkdown {...from} source={output.text} />
      </Suspense>
    )
  }
  const [width, height] = output.size ?? [320, 240]
  if (!near) return <div className="max-w-full" style={{ width, aspectRatio: `${width} / ${height}` }} />
  return <PictureButton src={output.src} alt={title} size={output.size} backdrop={output.backdrop} />
}
