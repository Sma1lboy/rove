import { resolveSecret, secretStatus, writeSecret } from "../state/integrations/secrets.ts"
import { getPersistedString, setPersistedString } from "../state/repos/repos.ts"

const URL_KEY = "bots.baseUrl"
const MODEL_KEY = "bots.model"
const TOKEN = "ROVE_BOT_AUTH_TOKEN"

export interface BotEndpoint {
  readonly baseUrl: string
  readonly model: string
  readonly keyHint: string
}

export function botEndpoint(): BotEndpoint {
  return {
    baseUrl: getPersistedString(URL_KEY)?.trim() ?? "",
    model: getPersistedString(MODEL_KEY)?.trim() ?? "",
    keyHint: secretStatus(TOKEN).hint,
  }
}

export function setBotEndpoint(next: { baseUrl?: string; model?: string; token?: string }): BotEndpoint {
  if (next.baseUrl !== undefined) {
    const url = next.baseUrl.trim()
    if (url && !/^https?:\/\/\S+$/.test(url)) throw new Error("the endpoint must be an http:// or https:// address")
    setPersistedString(URL_KEY, url)
    if (!url) writeSecret(TOKEN, "")
  }
  if (next.model !== undefined) setPersistedString(MODEL_KEY, next.model.trim())
  if (next.token?.trim()) writeSecret(TOKEN, next.token)
  return botEndpoint()
}

export function botEndpointEnv(): Record<string, string> {
  const { baseUrl, model } = botEndpoint()
  if (!baseUrl) return {}
  const token = resolveSecret(TOKEN)
  return {
    ANTHROPIC_BASE_URL: baseUrl,
    ...(token ? { ANTHROPIC_AUTH_TOKEN: token } : {}),
    ...(model ? { ANTHROPIC_MODEL: model } : {}),
  }
}
