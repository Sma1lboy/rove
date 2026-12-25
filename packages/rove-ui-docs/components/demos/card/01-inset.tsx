import { Card, CardInset, CardTitle } from "@sma1lboy/rove-ui/display/card.tsx"

const LINES = [
  { sign: "-", text: "const theme = await loadTheme()", tone: "text-destructive" },
  { sign: "+", text: "const theme = readThemeSync()", tone: "text-success" },
  { sign: " ", text: "render(<App theme={theme} />)", tone: "text-muted-foreground" },
] as const

export default function CardInsetDemo() {
  return (
    <div className="w-full max-w-sm rounded-overlay bg-canvas p-4">
      <Card>
        <CardInset className="px-3 py-2.5 font-mono text-meta leading-[1.7]">
          {LINES.map((line) => (
            <div key={line.text} className={`flex gap-2 whitespace-pre ${line.tone}`}>
              <span aria-hidden="true">{line.sign}</span>
              <span className="min-w-0 truncate">{line.text}</span>
            </div>
          ))}
        </CardInset>
        <CardTitle
          title="src/main.tsx"
          note="The inset sits 8px from the edge, so its corner is the card's minus 8px."
        />
      </Card>
    </div>
  )
}
