import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useEffect, useState } from "react"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { Tile } from "./tile.tsx"

const SAMPLES: Readonly<Record<string, string>> = {
  flow: "flowchart LR\n  a[开始] --> b{Ready?}\n  b -->|yes| c[(Store)]\n  b -->|no| a",
  quoted: "flowchart LR\n  a --> b",
  pie: 'pie title Lines changed\n  "web" : 61\n  "bridge" : 24\n  "docs" : 15',
  mindmap: "mindmap\n  root((Rove))\n    Web\n      Chat\n      Files\n    TUI\n    iOS",
  hostile:
    '%%{init: {"securityLevel": "loose", "themeCSS": "@import url(https://leak.test/a.css);"}}%%\nflowchart LR\n  a["<img src=https://leak.test/b.png onerror=alert(1)>"] --> b\n  c@{ img: "https://leak.test/c.png", w: 40, h: 40 }\n  click a "javascript:alert(1)"',
  broken: "flowchart LR\n  a[Start] -->",
  "too big": `flowchart LR\n${Array.from({ length: 4_000 }, (_, i) => `  a${i} --> a${i + 1}`).join("\n")}`,
}
const STREAM_MS = 30

export function DiagramTile() {
  const [pick, setPick] = useState("flow")
  const [shown, setShown] = useState<number | null>(null)
  const text = `Here is how it goes.\n\n\`\`\`mermaid\n${SAMPLES[pick]}\n\`\`\``
  const reply = pick === "quoted" ? text.replace(/^/gm, "> ") : text
  useEffect(() => {
    if (shown === null) return
    const timer = setTimeout(() => setShown(shown >= reply.length ? null : shown + 3), STREAM_MS)
    return () => clearTimeout(timer)
  }, [shown, reply.length])
  return (
    <Tile name="MermaidBlock" from="transcript/mermaid/mermaid-block.tsx" wide>
      <div className="flex w-full flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented
            label="Diagram"
            value={pick}
            picks={Object.keys(SAMPLES).map((value) => ({ value, label: value }))}
            onPick={setPick}
          />
          <Button onClick={() => setShown(0)}>Write it again</Button>
        </div>
        <MarkdownView key={pick} source={shown === null ? reply : reply.slice(0, shown)} rise={shown !== null} />
      </div>
    </Tile>
  )
}
