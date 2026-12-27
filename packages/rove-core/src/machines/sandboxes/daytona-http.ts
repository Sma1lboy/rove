export const DAYTONA_API = "https://app.daytona.io/api"
export const DAYTONA_TOOLBOX = "https://proxy.app.daytona.io/toolbox"
export const DAYTONA_SDK_VERSION = "0.244.0"
export const SANDBOX_TMP_SETUP = 'mkdir -p "$HOME/.rove/tmp"; export TMPDIR="$HOME/.rove/tmp"; '

export interface DaytonaSandbox {
  readonly id: string
  readonly state?: string
  readonly desiredState?: string
  readonly cpu?: number
  readonly memory?: number
  readonly disk?: number
  readonly autoDeleteInterval?: number
  readonly updatedAt?: string
  readonly errorReason?: string | null
  readonly toolboxProxyUrl?: string | null
}

export class DaytonaApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = "DaytonaApiError"
  }
}

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function redact(text: string, apiKey: string): string {
  return apiKey ? text.replaceAll(apiKey, "…") : text
}

async function apiErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "")
  try {
    const body = JSON.parse(text) as { message?: unknown; error?: unknown }
    const said = typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : ""
    if (said) return `HTTP ${res.status}: ${said}`
  } catch {}
  return text ? `HTTP ${res.status}: ${text.slice(0, 300)}` : `HTTP ${res.status}`
}

async function send(
  apiKey: string,
  url: string,
  init: RequestInit & { readonly timeoutMs?: number },
  where: string,
): Promise<unknown> {
  const { timeoutMs, ...rest } = init
  let res: Response
  try {
    res = await fetch(url, {
      ...rest,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "X-Daytona-SDK-Version": DAYTONA_SDK_VERSION,
        ...(rest.body ? { "Content-Type": "application/json" } : {}),
        ...(rest.headers as Record<string, string> | undefined),
      },
      ...(timeoutMs && timeoutMs > 0 ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    })
  } catch (err) {
    throw new Error(redact(`could not reach ${where} (${errorText(err)})`, apiKey))
  }
  if (!res.ok) throw new DaytonaApiError(res.status, redact(await apiErrorMessage(res), apiKey))
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

export async function daytonaRequest(
  apiKey: string,
  path: string,
  init: RequestInit & { readonly timeoutMs?: number } = {},
): Promise<unknown> {
  return send(apiKey, `${DAYTONA_API}${path}`, { timeoutMs: 30_000, ...init }, "Daytona")
}

export async function toolbox<T>(
  apiKey: string,
  url: string,
  init: RequestInit & { readonly timeoutMs?: number } = {},
): Promise<T> {
  return (await send(apiKey, url, { timeoutMs: 30_000, ...init }, "the sandbox")) as T
}

export function toBytes(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (Array.isArray(data)) return Buffer.concat(data.map((part) => toBytes(part)))
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  return Buffer.from(String(data))
}

export function wsUrl(base: string, path: string): string {
  return `${base.replace(/^http/, "ws")}${path}`
}
