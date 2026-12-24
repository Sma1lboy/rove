import { type ComponentProps, type ComponentType, createContext, useContext, useEffect, useMemo, useState } from "react"
import rehypeRaw from "rehype-raw"
import { Streamdown, type StreamdownProps, defaultRehypePlugins, registerRawHtmlPlugin } from "streamdown/core"
import { requireChunk } from "../../lib/chunk-load.ts"
import { requestRemembered } from "../../lib/remembered.ts"
import type { AppModel } from "../../model.ts"
import { SHARED, dropNewlinesBetweenBlocks, linkTarget } from "../../transcript/markdown/markdown-render.tsx"
import * as s from "../../ui/chat/transcript.ts"
import { type FileReply, resolveRef, typeOf } from "../page-bundle.ts"
import { hasMath, mathSource } from "./math-source.ts"
import { PictureButton } from "./picture-button.tsx"

registerRawHtmlPlugin(rehypeRaw)

type Schema = { readonly tagNames: readonly string[]; readonly protocols: Record<string, readonly string[]> }
const [sanitize, schema] = defaultRehypePlugins.sanitize as unknown as [never, Schema]
const SCHEMA = {
  ...schema,
  tagNames: schema.tagNames.filter((name) => name !== "source"),
  protocols: { ...schema.protocols, src: ["http", "https", "data", "attachment"] },
}
const REHYPE = [rehypeRaw, [sanitize, SCHEMA], dropNewlinesBetweenBlocks] as StreamdownProps["rehypePlugins"]

export interface CellSource {
  readonly model: AppModel
  readonly taskId: string
  readonly path: string
  readonly attachments: Readonly<Record<string, string>>
}
const From = createContext<CellSource | null>(null)

const PlainImage = SHARED.components?.img as ComponentType<ComponentProps<"img">>
const IMAGE_DATA = /^data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml)[;,]/i

function attached(src: string, attachments: CellSource["attachments"]): string | undefined {
  const name = src.slice("attachment:".length)
  return Object.entries(attachments).find(([key]) => key === name || encodeURI(key) === name)?.[1]
}

function CellImage({ src, alt = "" }: ComponentProps<"img">) {
  const from = useContext(From)
  if (typeof src !== "string" || !from) return alt
  const inside = src.startsWith("attachment:") ? attached(src, from.attachments) : IMAGE_DATA.test(src) ? src : null
  if (inside) return <PictureButton src={inside} alt={alt} />
  const path = inside === null ? resolveRef(from.path, src) : null
  if (!path) return <PlainImage src={linkTarget(src)} alt={alt || src} />
  return <BesideImage key={path} from={from} path={path} alt={alt || src} />
}

function BesideImage({ from, path, alt }: { from: CellSource; path: string; alt: string }) {
  const { model, taskId } = from
  const [src, setSrc] = useState<string | null>("")
  useEffect(() => {
    let live = true
    requestRemembered<FileReply>(model, "file.read", { taskId, path }).then(
      ({ base64 }) => live && setSrc(`data:${typeOf(path) ?? "image/png"};base64,${base64}`),
      () => live && setSrc(null),
    )
    return () => {
      live = false
    }
  }, [model, taskId, path])
  if (src === "") return <span className={s.CHAT_IMAGE_INLINE_LOADING} aria-busy="true" />
  return src === null ? alt : <PictureButton src={src} alt={alt} />
}

const COMPONENTS = { ...SHARED.components, img: CellImage } as StreamdownProps["components"]
const urlOf: StreamdownProps["urlTransform"] = (url, key) => (key === "src" ? url : linkTarget(url))

type MathPlugin = typeof import("./math.ts").math
let loadedMath: MathPlugin | null = null

function useMath(wanted: boolean): MathPlugin | "loading" | null {
  const [math, setMath] = useState<MathPlugin | "loading" | null>(loadedMath ?? "loading")
  useEffect(() => {
    if (!wanted || math !== "loading") return
    let live = true
    requireChunk(import("./math.ts")).then(
      (m) => {
        loadedMath = m.math
        if (live) setMath(m.math)
      },
      () => live && setMath(null),
    )
    return () => {
      live = false
    }
  }, [wanted, math])
  return wanted ? math : null
}

export function NotebookMarkdown({ source, ...from }: CellSource & { source: string }) {
  const { model, taskId, path, attachments } = from
  const math = useMath(hasMath(source))
  const value = useMemo(() => ({ model, taskId, path, attachments }), [model, taskId, path, attachments])
  const plugins = useMemo(() => (math && math !== "loading" ? { ...SHARED.plugins, math } : SHARED.plugins), [math])
  if (math === "loading") return <p className={`${s.MD_P} invisible`}>{source}</p>
  return (
    <From.Provider value={value}>
      <div className={s.MD}>
        <Streamdown
          {...SHARED}
          components={COMPONENTS}
          rehypePlugins={REHYPE}
          plugins={plugins}
          urlTransform={urlOf}
          mode="static"
        >
          {math ? mathSource(source) : source}
        </Streamdown>
      </div>
    </From.Provider>
  )
}
