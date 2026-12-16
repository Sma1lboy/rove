import { randomBytes } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import {
  buildUpstreamHeaders,
  buildUpstreamUrl,
  isSseResponse,
  pipeReadableToResponse,
  readRequestBody,
  writeJson,
  writeProtocolError,
} from "./http-helpers.ts"
import { type GatewayCredentialDeps, resolveProviderApiKey } from "./keychain.ts"
import { type ProviderGatewayRouter, isFailoverStatus, resolveUpstreamModel, scrubSecretText } from "./router.ts"
import {
  anthropicSseToOpenAiSse,
  anthropicToOpenAiRequest,
  anthropicToOpenAiResponse,
  extractRequestedModel,
  openAiSseToAnthropicSse,
  openAiToAnthropicRequest,
  openAiToAnthropicResponse,
  rewriteBodyModel,
} from "./translate.ts"
import type { GatewayProviderConfig, GatewayProviderProtocol } from "./types.ts"

export type GatewayFetch = (input: string, init?: RequestInit) => Promise<Response>

export interface ProxyForwardContext {
  readonly router: ProviderGatewayRouter
  readonly fetchImpl: GatewayFetch
  readonly now: () => number
  readonly credentialDeps?: GatewayCredentialDeps
}

interface FailureSummary {
  status: number
  body: string | null
  contentType: string | null
  message: string
}

async function parseProxyRequestBody(
  req: IncomingMessage,
  res: ServerResponse,
  inboundProtocol: GatewayProviderProtocol,
): Promise<{ parsedBody: Record<string, unknown>; requestedModel: string } | null> {
  let rawBody: Buffer
  try {
    rawBody = await readRequestBody(req)
  } catch (err) {
    writeProtocolError(res, inboundProtocol, 413, err instanceof Error ? err.message : String(err))
    return null
  }

  let parsedBody: Record<string, unknown>
  try {
    const json: unknown = JSON.parse(rawBody.toString("utf8"))
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("body must be a JSON object")
    parsedBody = json as Record<string, unknown>
  } catch (err) {
    writeProtocolError(
      res,
      inboundProtocol,
      400,
      `invalid JSON body: ${err instanceof Error ? err.message : String(err)}`,
    )
    return null
  }

  const requestedModel = extractRequestedModel(parsedBody)
  if (!requestedModel) {
    writeProtocolError(res, inboundProtocol, 400, "model is required")
    return null
  }
  return { parsedBody, requestedModel }
}

function selectReadyProviders(
  router: ProviderGatewayRouter,
  res: ServerResponse,
  requestId: string,
  inboundProtocol: GatewayProviderProtocol,
  requestedModel: string,
): readonly GatewayProviderConfig[] | null {
  const { ready, cooling } = router.selectCandidates(requestedModel)
  if (ready.length === 0 && cooling.length === 0) {
    router.emitLog({
      event: "exhausted",
      requestId,
      inboundProtocol,
      model: requestedModel,
      status: 404,
      reason: "no configured provider matches requested model",
    })
    writeProtocolError(res, inboundProtocol, 404, `no configured gateway provider offers model "${requestedModel}"`)
    return null
  }

  if (ready.length === 0) {
    const earliestMs = Math.min(...cooling.map((c) => c.retryAfterMs))
    const retryAfterSec = Math.max(1, Math.ceil(earliestMs / 1000))
    router.emitLog({
      event: "exhausted",
      requestId,
      inboundProtocol,
      model: requestedModel,
      status: 429,
      cooldownMs: earliestMs,
      reason: "all matching providers are in cooldown",
    })
    writeProtocolError(
      res,
      inboundProtocol,
      429,
      `all configured providers for model "${requestedModel}" are in cooldown; retry in ${retryAfterSec}s`,
      { "retry-after": String(retryAfterSec) },
    )
    return null
  }

  return ready
}

function prepareOutboundPayload(
  parsedBody: Record<string, unknown>,
  inboundProtocol: GatewayProviderProtocol,
  providerProtocol: GatewayProviderProtocol,
  endpointPath: string,
  upstreamModel: string,
): { translated: boolean; outboundBody: Record<string, unknown>; upstreamPath: string } {
  const translated = inboundProtocol !== providerProtocol
  if (!translated) {
    return { translated, outboundBody: rewriteBodyModel(parsedBody, upstreamModel), upstreamPath: endpointPath }
  }
  if (inboundProtocol === "anthropic" && providerProtocol === "openai") {
    return {
      translated,
      outboundBody: anthropicToOpenAiRequest(parsedBody, upstreamModel),
      upstreamPath: "/v1/chat/completions",
    }
  }
  return {
    translated,
    outboundBody: openAiToAnthropicRequest(parsedBody, upstreamModel),
    upstreamPath: "/v1/messages",
  }
}

async function relayUpstreamSuccess(
  res: ServerResponse,
  upstreamRes: Response,
  providerId: string,
  inboundProtocol: GatewayProviderProtocol,
  requestedModel: string,
  translated: boolean,
): Promise<void> {
  if (!translated) {
    const outHeaders: Record<string, string> = {
      "content-type": upstreamRes.headers.get("content-type") ?? "application/json; charset=utf-8",
      "x-rove-gateway-provider": providerId,
    }
    if (isSseResponse(upstreamRes)) outHeaders["cache-control"] = "no-cache"
    res.writeHead(upstreamRes.status, outHeaders)
    if (upstreamRes.body) await pipeReadableToResponse(upstreamRes.body, res)
    else res.end(await upstreamRes.text())
    return
  }

  if (isSseResponse(upstreamRes) && upstreamRes.body) {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      "x-rove-gateway-provider": providerId,
    })
    const converted =
      inboundProtocol === "anthropic"
        ? openAiSseToAnthropicSse(upstreamRes.body, requestedModel)
        : anthropicSseToOpenAiSse(upstreamRes.body, requestedModel)
    await pipeReadableToResponse(converted, res)
    return
  }

  const rawJson = await upstreamRes.json().catch(() => null)
  if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
    writeProtocolError(res, inboundProtocol, 502, "upstream returned non-JSON response")
    return
  }
  const converted =
    inboundProtocol === "anthropic"
      ? openAiToAnthropicResponse(rawJson as Record<string, unknown>, requestedModel)
      : anthropicToOpenAiResponse(rawJson as Record<string, unknown>, requestedModel)
  writeJson(res, 200, converted, { "x-rove-gateway-provider": providerId })
}

async function relayPassthroughError(
  res: ServerResponse,
  upstreamRes: Response,
  inboundProtocol: GatewayProviderProtocol,
  translated: boolean,
): Promise<void> {
  const errText = await upstreamRes.text().catch(() => "")
  if (!translated) {
    res.writeHead(upstreamRes.status, {
      "content-type": upstreamRes.headers.get("content-type") ?? "application/json; charset=utf-8",
    })
    res.end(errText)
  } else {
    writeProtocolError(res, inboundProtocol, upstreamRes.status, errText || `upstream HTTP ${upstreamRes.status}`)
  }
}

interface ProviderAttemptMeta {
  readonly requestId: string
  readonly inboundProtocol: GatewayProviderProtocol
  readonly requestedModel: string
  readonly attempt: number
}

function recordMissingApiKey(
  router: ProviderGatewayRouter,
  provider: GatewayProviderConfig,
  meta: ProviderAttemptMeta,
  failure: FailureSummary,
): void {
  const cooldownMs = router.recordFailoverFailure(provider.id, {
    status: null,
    reason: "missing API key in keychain/env",
  })
  router.emitLog({
    event: "failover",
    requestId: meta.requestId,
    inboundProtocol: meta.inboundProtocol,
    model: meta.requestedModel,
    providerId: provider.id,
    upstreamProtocol: provider.protocol,
    attempt: meta.attempt,
    cooldownMs,
    reason: "missing API key",
  })
  failure.message = `provider "${provider.id}" has no API key configured`
}

async function fetchUpstreamResponse(
  ctx: ProxyForwardContext,
  provider: GatewayProviderConfig,
  upstreamUrl: string,
  upstreamHeaders: Record<string, string>,
  outboundBody: Record<string, unknown>,
  upstreamModel: string,
  meta: ProviderAttemptMeta,
  failure: FailureSummary,
): Promise<{ response: Response; latencyMs: number } | null> {
  const startedAt = ctx.now()
  try {
    const response = await ctx.fetchImpl(upstreamUrl, {
      method: "POST",
      headers: upstreamHeaders,
      body: JSON.stringify(outboundBody),
      signal: AbortSignal.timeout(ctx.router.getConfig().requestTimeoutMs),
    })
    return { response, latencyMs: ctx.now() - startedAt }
  } catch (err) {
    const latencyMs = ctx.now() - startedAt
    const reason = err instanceof Error ? err.message : String(err)
    const cooldownMs = ctx.router.recordFailoverFailure(provider.id, { status: null, reason })
    ctx.router.emitLog({
      event: "failover",
      requestId: meta.requestId,
      inboundProtocol: meta.inboundProtocol,
      model: meta.requestedModel,
      providerId: provider.id,
      upstreamProtocol: provider.protocol,
      upstreamModel,
      latencyMs,
      attempt: meta.attempt,
      cooldownMs,
      reason,
    })
    failure.status = 502
    failure.body = null
    failure.message = `provider "${provider.id}" request error: ${scrubSecretText(reason)}`
    return null
  }
}

async function recordFailoverHttpStatus(
  router: ProviderGatewayRouter,
  provider: GatewayProviderConfig,
  upstreamRes: Response,
  upstreamModel: string,
  latencyMs: number,
  translated: boolean,
  meta: ProviderAttemptMeta,
  failure: FailureSummary,
): Promise<void> {
  const retryAfter = upstreamRes.headers.get("retry-after")
  const errText = await upstreamRes.text().catch(() => "")
  const cooldownMs = router.recordFailoverFailure(provider.id, {
    status: upstreamRes.status,
    reason: `upstream HTTP ${upstreamRes.status}`,
    retryAfterHeader: retryAfter,
  })
  router.emitLog({
    event: "failover",
    requestId: meta.requestId,
    inboundProtocol: meta.inboundProtocol,
    model: meta.requestedModel,
    providerId: provider.id,
    upstreamProtocol: provider.protocol,
    upstreamModel,
    status: upstreamRes.status,
    latencyMs,
    attempt: meta.attempt,
    cooldownMs,
    reason: `HTTP ${upstreamRes.status}`,
  })
  failure.status = upstreamRes.status
  failure.body = !translated ? errText : null
  failure.contentType = !translated ? upstreamRes.headers.get("content-type") : null
  failure.message = `provider "${provider.id}" returned HTTP ${upstreamRes.status}`
}

async function tryForwardToProvider(
  ctx: ProxyForwardContext,
  req: IncomingMessage,
  res: ServerResponse,
  provider: GatewayProviderConfig,
  parsedBody: Record<string, unknown>,
  endpointPath: string,
  meta: ProviderAttemptMeta,
  failure: FailureSummary,
): Promise<boolean> {
  const resolvedKey = resolveProviderApiKey(provider, ctx.credentialDeps)
  if (!resolvedKey) {
    recordMissingApiKey(ctx.router, provider, meta, failure)
    return false
  }

  const upstreamModel = resolveUpstreamModel(provider, meta.requestedModel)
  if (endpointPath === "/v1/messages/count_tokens" && provider.protocol !== "anthropic") return false

  const { translated, outboundBody, upstreamPath } = prepareOutboundPayload(
    parsedBody,
    meta.inboundProtocol,
    provider.protocol,
    endpointPath,
    upstreamModel,
  )
  const fetched = await fetchUpstreamResponse(
    ctx,
    provider,
    buildUpstreamUrl(provider, upstreamPath),
    buildUpstreamHeaders(provider, resolvedKey.key, req.headers),
    outboundBody,
    upstreamModel,
    meta,
    failure,
  )
  if (!fetched) return false

  const { response: upstreamRes, latencyMs } = fetched
  if (isFailoverStatus(upstreamRes.status)) {
    await recordFailoverHttpStatus(
      ctx.router,
      provider,
      upstreamRes,
      upstreamModel,
      latencyMs,
      translated,
      meta,
      failure,
    )
    return false
  }

  const logBase = {
    event: "request" as const,
    requestId: meta.requestId,
    inboundProtocol: meta.inboundProtocol,
    model: meta.requestedModel,
    providerId: provider.id,
    upstreamProtocol: provider.protocol,
    upstreamModel,
    status: upstreamRes.status,
    latencyMs,
    attempt: meta.attempt,
  }
  if (!upstreamRes.ok) {
    ctx.router.recordPassthroughError(provider.id, upstreamRes.status)
    ctx.router.emitLog(logBase)
    await relayPassthroughError(res, upstreamRes, meta.inboundProtocol, translated)
    return true
  }

  ctx.router.recordSuccess(provider.id, upstreamRes.status)
  ctx.router.emitLog(logBase)
  await relayUpstreamSuccess(res, upstreamRes, provider.id, meta.inboundProtocol, meta.requestedModel, translated)
  return true
}

export async function forwardProxyRequest(
  ctx: ProxyForwardContext,
  req: IncomingMessage,
  res: ServerResponse,
  inboundProtocol: GatewayProviderProtocol,
  endpointPath: string,
): Promise<void> {
  const requestId = randomBytes(6).toString("hex")
  const parsed = await parseProxyRequestBody(req, res, inboundProtocol)
  if (!parsed) return

  const ready = selectReadyProviders(ctx.router, res, requestId, inboundProtocol, parsed.requestedModel)
  if (!ready) return

  const failure: FailureSummary = {
    status: 502,
    body: null,
    contentType: null,
    message: "all matching providers failed",
  }
  let attempt = 0
  for (const provider of ready) {
    attempt++
    const handled = await tryForwardToProvider(
      ctx,
      req,
      res,
      provider,
      parsed.parsedBody,
      endpointPath,
      { requestId, inboundProtocol, requestedModel: parsed.requestedModel, attempt },
      failure,
    )
    if (handled) return
  }

  ctx.router.emitLog({
    event: "exhausted",
    requestId,
    inboundProtocol,
    model: parsed.requestedModel,
    status: failure.status,
    attempt,
    reason: failure.message,
  })
  if (failure.body !== null && failure.contentType) {
    res.writeHead(failure.status, { "content-type": failure.contentType })
    res.end(failure.body)
  } else {
    writeProtocolError(res, inboundProtocol, failure.status, failure.message)
  }
}
