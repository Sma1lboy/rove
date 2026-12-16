import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../sessions/ask-agent.ts"

export function reportProblem(model: AppModel, given?: { text: string; kind: string }): Promise<void> {
  const prompt = t("settings.feedback.reportPrompt")
  return askAgent(model, given ? `${prompt}\n\n${t("settings.feedback.reportGiven", given)}` : prompt)
}
