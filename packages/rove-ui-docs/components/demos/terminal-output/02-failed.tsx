import { TerminalOutput } from "@sma1lboy/rove-ui/ai/terminal-output.tsx"

const ESC = "\u001b"
const OUTPUT = `${ESC}[1mbun test${ESC}[0m ${ESC}[2mv1.3.13${ESC}[0m

src/billing/refund.test.ts:
${ESC}[32m✓${ESC}[0m a full refund marks the order refunded ${ESC}[2m[11.92ms]${ESC}[0m
${ESC}[31m✗${ESC}[0m a part refund keeps the order open ${ESC}[2m[5.10ms]${ESC}[0m

${ESC}[31merror${ESC}[0m: expect(received).toBe(expected)

Expected: ${ESC}[32m"partly_refunded"${ESC}[0m
Received: ${ESC}[31m"refunded"${ESC}[0m

      ${ESC}[2mat${ESC}[0m ${ESC}[36msrc/billing/refund.test.ts${ESC}[0m${ESC}[2m:14:24${ESC}[0m

${ESC}[32m 1 pass${ESC}[0m
${ESC}[41;1m 1 fail ${ESC}[0m
Ran 2 tests across 1 file. ${ESC}[2m[96.00ms]${ESC}[0m
`

export default function TerminalOutputFailed() {
  return (
    <TerminalOutput
      className="w-full max-w-xl"
      cwd="~/shop"
      command="bun test src/billing/refund.test.ts"
      output={OUTPUT}
      exitCode={1}
      duration="0.1s"
    />
  )
}
