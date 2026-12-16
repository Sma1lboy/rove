import type { AppModel } from "../model.ts"
import type { NewSessionStart } from "../ui.ts"
import { ForkComposer, RetryLoading, RunAgainComposer } from "./continue-chat-dialog.tsx"
import { HandoffComposer } from "./new-session-frame.tsx"
import { StartComposer } from "./new-session-view.tsx"

export function NewSessionView({ model, seed }: { model: AppModel; seed: NewSessionStart }) {
  if (seed.forkOf) return <ForkComposer model={model} seed={seed} taskId={seed.forkOf} />
  if (seed.runAgain) return <RunAgainComposer model={model} seed={seed} taskId={seed.runAgain} />
  if (seed.loadingRetry) return <RetryLoading seed={seed} />
  if (seed.handoff) return <HandoffComposer model={model} seed={seed} source={seed.handoff} />
  return <StartComposer model={model} seed={seed} />
}
