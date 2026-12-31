import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { startShell } from "../../new-session/new-session-shell.ts"

const LOOK_MS = 2_000
const GIVE_UP_MS = 30 * 60_000

async function returnOnceSignedIn(model: AppModel, engine: string, taskId: string): Promise<void> {
  const until = Date.now() + GIVE_UP_MS
  let listed = false
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
    const here = model.tasks.get()?.tasks.some((task) => task.id === taskId) === true
    if (listed && !here) return
    listed ||= here
    const reply = await model.client
      .request<{ signedIn: boolean }>("welcome.signedIn", { engine })
      .catch(() => ({ signedIn: false }))
    if (reply.signedIn) return void (await model.act("task.delete", { taskId }))
  }
}

export async function signInTo(
  model: AppModel,
  engine: { readonly id: string; readonly name: string; readonly signIn?: string },
): Promise<void> {
  const taskId = await startShell(
    (op, args) => model.client.request(op, args),
    null,
    engine.signIn ?? engine.id,
    t("firstRun.loginFix", { name: engine.name }),
  )
  if (!taskId) return
  model.selectWhenListed(taskId)
  void returnOnceSignedIn(model, engine.id, taskId).catch(() => {})
}
