import { TerminalOutput } from "@sma1lboy/rove-ui/ai/terminal-output.tsx"

const ESC = "\u001b"
const OUTPUT = `${ESC}[1mbun test${ESC}[0m ${ESC}[2mv1.3.13${ESC}[0m

src/billing/refund.test.ts:
${ESC}[32m✓${ESC}[0m a full refund marks the order refunded ${ESC}[2m[12.41ms]${ESC}[0m
${ESC}[32m✓${ESC}[0m a refund larger than the charge is refused ${ESC}[2m[3.08ms]${ESC}[0m
${ESC}[32m✓${ESC}[0m a part refund keeps the order open ${ESC}[2m[4.77ms]${ESC}[0m
${ESC}[33m»${ESC}[0m a refund after the window is refused ${ESC}[2m(skipped)${ESC}[0m

src/billing/format-money.test.ts:
${ESC}[32m✓${ESC}[0m formats cents as dollars ${ESC}[2m[0.31ms]${ESC}[0m
${ESC}[32m✓${ESC}[0m takes a currency ${ESC}[2m[0.22ms]${ESC}[0m

${ESC}[32m 5 pass${ESC}[0m
${ESC}[33m 1 skip${ESC}[0m
${ESC}[2m 0 fail${ESC}[0m
 9 expect() calls
Ran 6 tests across 2 files. ${ESC}[2m[184.00ms]${ESC}[0m
`

export default function TerminalOutputDemo() {
  return (
    <TerminalOutput
      className="w-full max-w-xl"
      cwd="~/shop"
      command="bun test billing"
      output={OUTPUT}
      exitCode={0}
      duration="0.2s"
    />
  )
}
