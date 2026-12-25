import { Citation } from "@sma1lboy/rove-ui/ai/source-citations.tsx"

const MDN = {
  id: "1",
  title: "Number.prototype.toFixed()",
  url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toFixed",
  snippet: "The number is rounded if necessary, and the fractional part is padded with zeros.",
}
const GUIDE = {
  id: "2",
  title: "What every programmer should know about floating point",
  url: "https://floating-point-gui.de/",
  snippet: "0.1 + 0.2 is not 0.3, because neither has an exact binary form.",
}

export default function SourceCitationsInline() {
  return (
    <p className="m-0 w-full max-w-md pt-16 text-title leading-[1.6]">
      The cent goes missing because each line is rounded before the sum
      <Citation index={1} source={MDN} />, and 1.005 is stored as slightly less than itself
      <Citation index={2} source={GUIDE} />.
    </p>
  )
}
