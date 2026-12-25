import { Sources } from "@sma1lboy/rove-ui/ai/source-citations.tsx"

const SOURCES = [
  {
    id: "1",
    title: "Number.prototype.toFixed() rounds half away from zero, sometimes",
    url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toFixed",
    date: "Mar 2026",
  },
  {
    id: "2",
    title: "What every programmer should know about floating point",
    url: "https://floating-point-gui.de/",
    date: "2024",
  },
  { id: "3", title: "Refunds: partial refunds and rounding", url: "https://docs.stripe.com/refunds", date: "Nov 2026" },
]

export default function SourceCitationsDemo() {
  return (
    <div className="w-full max-w-md">
      <Sources sources={SOURCES} defaultOpen />
    </div>
  )
}
