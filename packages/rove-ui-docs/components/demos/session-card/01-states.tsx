import { SessionCard } from "@sma1lboy/rove-ui/ai/session-card.tsx"

export default function SessionCardStates() {
  return (
    <div className="grid w-full max-w-2xl grid-cols-2 gap-3 rounded-panel bg-canvas p-4 w-narrow:grid-cols-1">
      <SessionCard
        title="Add CSV export to the invoices page"
        state="waiting"
        stateLabel="Wants to run a command"
        updated="now"
        preview="bun add papaparse"
        branch="feat/invoice-csv"
        model="Opus"
        usage={{ percent: 18 }}
        unread={1}
        onOpen={() => {}}
      />
      <SessionCard
        title="Upgrade the test runner"
        state="done"
        updated="14m"
        preview="All 212 tests pass."
        branch="chore/test-runner"
        model="Haiku"
        usage={{ percent: 61 }}
        added={48}
        removed={131}
        onOpen={() => {}}
      />
      <SessionCard
        title="Migrate webhooks to the new signature check, including the retry queue and the dead-letter path"
        state="error"
        updated="1h"
        preview="Type error in src/webhooks/verify.ts"
        branch="feat/webhook-signatures-v2-with-retry-queue"
        model="Sonnet"
        usage={{ percent: 93 }}
        added={7}
        removed={0}
        onOpen={() => {}}
      />
      <SessionCard
        title="Look into slow cold starts"
        state="idle"
        updated="Yesterday"
        model="Sonnet"
        onOpen={() => {}}
      />
    </div>
  )
}
