import { createMathPlugin } from "@streamdown/math"
import "katex/dist/katex.min.css"
import { TEX_OPTIONS } from "../../transcript/markdown/tex-options.ts"

const plugin = createMathPlugin({ singleDollarTextMath: true })
const render = (Array.isArray(plugin.rehypePlugin) ? plugin.rehypePlugin[0] : plugin.rehypePlugin) as never

export const math = {
  ...plugin,
  rehypePlugin: [render, TEX_OPTIONS],
} as typeof plugin
