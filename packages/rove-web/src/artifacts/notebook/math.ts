import { createMathPlugin } from "@streamdown/math"
import "katex/dist/katex.min.css"

const plugin = createMathPlugin({ singleDollarTextMath: true })
const render = (Array.isArray(plugin.rehypePlugin) ? plugin.rehypePlugin[0] : plugin.rehypePlugin) as never

export const math = {
  ...plugin,
  rehypePlugin: [render, { strict: "ignore", trust: false, maxSize: 50, errorColor: "var(--error)" }],
} as typeof plugin
