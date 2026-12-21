import type { EngineActivityDetail } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"

export function isTransientFailureText(message: string): boolean {
  return /unable to connect|fetch failed|network error|connection (error|refused|reset|closed)|socket hang up|econn(refused|reset)|etimedout|enotfound|eai_again|\b50[0234]\b|internal server error|bad gateway|service unavailable|gateway timeout/i.test(
    message,
  )
}

export function failureDetailFromPayload(payload: Record<string, unknown>): EngineActivityDetail {
  const raw = typeof payload.error_message === "string" ? payload.error_message : ""
  const message = raw.toLowerCase()
  const note = raw ? raw.slice(0, 200) : undefined
  const failure: NonNullable<EngineActivityDetail["failure"]> = (() => {
    if (/insufficient|credit|billing|payment required|\b402\b|quota exceeded|out of credits/.test(message)) {
      return "billing"
    }
    if (/rate.?limit|too many requests|\b429\b|overloaded|capacity/.test(message)) return "rate_limit"
    if (isTransientFailureText(message)) return "transient"
    return "other"
  })()
  return { failure, ...(note ? { note } : {}) }
}
