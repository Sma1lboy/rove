import type { RenderResult, SvgRenderOptions } from "mermaid"

export interface Drawing {
  readonly src: string
  readonly width: number
  readonly height: number
}

export type Colors = Readonly<Record<string, string | boolean>>

export interface Order {
  readonly source: string
  readonly colors: Colors
  readonly maxSource: number
}

export const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif"
const MAX_EDGES = 500
const MAX_NODES = 1_000
const MAX_SVG = 2_000_000

export type Mermaid = { render(id: string, text: string, options: SvgRenderOptions): Promise<RenderResult> }

export function drawingOf(svg: string, width: number, height: number, paper: string): Drawing {
  const sized = svg
    .replace(/^(<svg\b[^>]*?) width="100%"/, `$1 width="${width}" height="${height}"`)
    .replace(/^(<svg\b[^>]*? style=")/, `$1background:${paper};`)
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`, width, height }
}

export async function drawWith(mermaid: Mermaid, { source, colors, maxSource }: Order): Promise<Drawing> {
  const { svg, width, height } = await mermaid.render("d", source, {
    config: {
      theme: "base",
      themeVariables: colors,
      fontFamily: FONT,
      securityLevel: "strict",
      output: { cssVariables: false, dataAst: false },
      limits: { maxSourceLength: maxSource, maxEdges: MAX_EDGES, maxNodes: MAX_NODES, maxOutputLength: MAX_SVG },
    },
  })
  return drawingOf(svg, width, height, String(colors.background))
}

export const reasonOf = (err: unknown): string => {
  const said = err as { shortMessage?: unknown; line?: unknown; message?: unknown } | null
  if (typeof said?.shortMessage !== "string")
    return (
      String(said?.message ?? err)
        .split("\n")[0]
        ?.slice(0, 200) ?? ""
    )
  const short = said.shortMessage.split("\n")[0]?.slice(0, 200) ?? ""
  return typeof said.line === "number" ? `${short.replace(/\.$/, "")} (line ${said.line})` : short
}
