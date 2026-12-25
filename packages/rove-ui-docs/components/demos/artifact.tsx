import { Artifact } from "@sma1lboy/rove-ui/ai/artifact.tsx"
import { CodeBlock } from "@sma1lboy/rove-ui/ai/code-block.tsx"
import { CopyButton } from "@sma1lboy/rove-ui/ai/copy-button.tsx"
import { useState } from "react"

const CODE = `export function Receipt({ lines, refund }: { lines: Line[]; refund: number }) {
  const parts = refundShare(lines, refund)
  return (
    <table>
      <tbody>
        {lines.map((line, i) => (
          <tr key={line.id}>
            <td>{line.name}</td>
            <td>{formatMoney(parts[i])}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Refunded</td>
          <td>{formatMoney(refund)}</td>
        </tr>
      </tfoot>
    </table>
  )
}
`
const VIEWS = [
  { value: "preview", label: "Preview" },
  { value: "code", label: "Code" },
] as const
const LINES = [
  ["Shirt", "$33.33"],
  ["Socks", "$33.33"],
  ["Hat", "$33.34"],
] as const

export default function ArtifactDemo() {
  const [view, setView] = useState("preview")
  return (
    <Artifact
      className="h-96 w-full max-w-xl"
      title="Receipt.tsx"
      meta="Version 2"
      views={VIEWS}
      view={view}
      onView={setView}
      actions={<CopyButton text={CODE} label="Copy the code" />}
      onClose={() => {}}
      footer="Made in this chat. Changes you ask for become a new version."
    >
      {view === "code" ? (
        <CodeBlock code={CODE} language="tsx" header={false} lineNumbers maxLines={0} />
      ) : (
        <div className="grid h-full place-items-center rounded-item bg-canvas p-6">
          <table className="w-64 border-collapse text-body tabular-nums">
            <tbody>
              {LINES.map(([name, amount]) => (
                <tr key={name} className="border-0 border-b-hairline border-solid border-border">
                  <td className="py-2">{name}</td>
                  <td className="py-2 text-right">{amount}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className="pt-3">Refunded</td>
                <td className="pt-3 text-right">$100.00</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Artifact>
  )
}
