const SEAL = "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads; frame-ancestors 'self'"

export function seal(headers: Headers): void {
  headers.set("Content-Security-Policy", SEAL)
  headers.set("Access-Control-Allow-Origin", "null")
  headers.set("Access-Control-Allow-Credentials", "true")
}

export function sealedRedirect(to: string): Response {
  const headers = new Headers({ Location: to, "Cache-Control": "no-store" })
  seal(headers)
  return new Response(null, { status: 307, headers })
}

export function sealedPreflight(req: Request): Response | null {
  const method = req.headers.get("access-control-request-method")
  if (req.method !== "OPTIONS" || method === null) return null
  const headers = new Headers({ "Access-Control-Allow-Methods": method, "Cache-Control": "no-store" })
  const asked = req.headers.get("access-control-request-headers")
  if (asked) headers.set("Access-Control-Allow-Headers", asked)
  seal(headers)
  return new Response(null, { status: 204, headers })
}
