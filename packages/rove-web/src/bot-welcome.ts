import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { toast } from "./ui.ts"

async function sendGreeting(model: AppModel, taskId: string, name: string, prompt: string): Promise<void> {
  const sent = await model.client
    .request<{ delivered: boolean; queued?: boolean }>("tab.send", { taskId, prompt })
    .catch(() => null)
  if (sent?.delivered || sent?.queued) return
  offerGreetingRetry(model, taskId, name, prompt)
}

export function offerGreetingRetry(model: AppModel, taskId: string, name: string, prompt: string): void {
  let retried = false
  toast(
    t("bots.greetingUnconfirmed", { name }),
    "warning",
    {
      label: t("chatbar.resend"),
      run: () => {
        if (retried) return
        retried = true
        void sendGreeting(model, taskId, name, prompt)
      },
    },
    30_000,
  )
}
