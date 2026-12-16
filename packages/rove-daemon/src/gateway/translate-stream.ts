import { randomBytes } from "node:crypto"

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

function randomId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`
}

export function mapOpenAiFinishReason(reason: unknown): string {
  switch (reason) {
    case "stop":
      return "end_turn"
    case "length":
      return "max_tokens"
    case "tool_calls":
    case "function_call":
      return "tool_use"
    case "content_filter":
      return "refusal"
    default:
      return "end_turn"
  }
}

export function mapAnthropicStopReason(reason: unknown): string {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return "stop"
    case "max_tokens":
      return "length"
    case "tool_use":
      return "tool_calls"
    case "refusal":
      return "content_filter"
    default:
      return "stop"
  }
}

function formatAnthropicSse(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

function formatOpenAiSse(data: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`)
}

function transformSseDataLines(
  upstream: ReadableStream<Uint8Array>,
  onDataLine: (payload: string, controller: ReadableStreamDefaultController<Uint8Array>) => void,
  onEof: (controller: ReadableStreamDefaultController<Uint8Array>) => void,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder()
  let buffer = ""
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstream.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split(/\r?\n/)
          buffer = lines.pop() ?? ""
          for (const line of lines) {
            if (!line.startsWith("data:")) continue
            const payload = line.slice(5).trim()
            if (payload) onDataLine(payload, controller)
          }
        }
        onEof(controller)
        controller.close()
      } catch (err) {
        controller.error(err)
      } finally {
        reader.releaseLock()
      }
    },
  })
}

interface OpenAiToAnthropicState {
  readonly messageId: string
  readonly requestedModel: string
  started: boolean
  finished: boolean
  nextBlockIndex: number
  textBlockIndex: number | null
  readonly toolBlocks: Map<number, number>
  stopReason: string
  inputTokens: number
  outputTokens: number
}

function ensureAnthropicMessageStart(
  state: OpenAiToAnthropicState,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  if (state.started) return
  state.started = true
  controller.enqueue(
    formatAnthropicSse("message_start", {
      type: "message_start",
      message: {
        id: state.messageId,
        type: "message",
        role: "assistant",
        model: state.requestedModel,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: state.inputTokens, output_tokens: 0 },
      },
    }),
  )
}

function closeOpenAnthropicBlocks(
  state: OpenAiToAnthropicState,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  if (state.textBlockIndex !== null) {
    controller.enqueue(
      formatAnthropicSse("content_block_stop", { type: "content_block_stop", index: state.textBlockIndex }),
    )
    state.textBlockIndex = null
  }
  for (const blockIndex of state.toolBlocks.values()) {
    controller.enqueue(formatAnthropicSse("content_block_stop", { type: "content_block_stop", index: blockIndex }))
  }
  state.toolBlocks.clear()
}

function emitAnthropicFinish(
  state: OpenAiToAnthropicState,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  if (state.finished) return
  state.finished = true
  ensureAnthropicMessageStart(state, controller)
  closeOpenAnthropicBlocks(state, controller)
  controller.enqueue(
    formatAnthropicSse("message_delta", {
      type: "message_delta",
      delta: { stop_reason: state.stopReason, stop_sequence: null },
      usage: { output_tokens: state.outputTokens },
    }),
  )
  controller.enqueue(formatAnthropicSse("message_stop", { type: "message_stop" }))
}

function emitOpenAiToolCallDeltas(
  state: OpenAiToAnthropicState,
  toolCalls: unknown[],
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  for (const tc of toolCalls) {
    if (!isRecord(tc)) continue
    const openAiIdx = typeof tc.index === "number" ? tc.index : 0
    const fn = isRecord(tc.function) ? tc.function : {}
    let blockIndex = state.toolBlocks.get(openAiIdx)
    if (blockIndex === undefined) {
      if (state.textBlockIndex !== null) {
        controller.enqueue(
          formatAnthropicSse("content_block_stop", { type: "content_block_stop", index: state.textBlockIndex }),
        )
        state.textBlockIndex = null
      }
      blockIndex = state.nextBlockIndex++
      state.toolBlocks.set(openAiIdx, blockIndex)
      controller.enqueue(
        formatAnthropicSse("content_block_start", {
          type: "content_block_start",
          index: blockIndex,
          content_block: {
            type: "tool_use",
            id: typeof tc.id === "string" ? tc.id : randomId("toolu"),
            name: typeof fn.name === "string" ? fn.name : "tool",
            input: {},
          },
        }),
      )
    }
    if (typeof fn.arguments === "string" && fn.arguments.length > 0) {
      controller.enqueue(
        formatAnthropicSse("content_block_delta", {
          type: "content_block_delta",
          index: blockIndex,
          delta: { type: "input_json_delta", partial_json: fn.arguments },
        }),
      )
    }
  }
}

function handleOpenAiDataLine(
  state: OpenAiToAnthropicState,
  payload: string,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  if (payload === "[DONE]") {
    emitAnthropicFinish(state, controller)
    return
  }
  const parsed = safeJsonParse(payload)
  if (!isRecord(parsed)) return
  if (isRecord(parsed.usage)) {
    if (typeof parsed.usage.prompt_tokens === "number") state.inputTokens = parsed.usage.prompt_tokens
    if (typeof parsed.usage.completion_tokens === "number") state.outputTokens = parsed.usage.completion_tokens
  }
  const choices = Array.isArray(parsed.choices) ? parsed.choices : []
  const first = isRecord(choices[0]) ? choices[0] : null
  if (!first) return

  ensureAnthropicMessageStart(state, controller)
  const delta = isRecord(first.delta) ? first.delta : {}

  if (typeof delta.content === "string" && delta.content.length > 0) {
    if (state.textBlockIndex === null) {
      state.textBlockIndex = state.nextBlockIndex++
      controller.enqueue(
        formatAnthropicSse("content_block_start", {
          type: "content_block_start",
          index: state.textBlockIndex,
          content_block: { type: "text", text: "" },
        }),
      )
    }
    controller.enqueue(
      formatAnthropicSse("content_block_delta", {
        type: "content_block_delta",
        index: state.textBlockIndex,
        delta: { type: "text_delta", text: delta.content },
      }),
    )
  }

  if (Array.isArray(delta.tool_calls)) emitOpenAiToolCallDeltas(state, delta.tool_calls, controller)
  if (first.finish_reason !== undefined && first.finish_reason !== null) {
    state.stopReason = mapOpenAiFinishReason(first.finish_reason)
  }
}

export function openAiSseToAnthropicSse(
  upstream: ReadableStream<Uint8Array>,
  requestedModel: string,
): ReadableStream<Uint8Array> {
  const state: OpenAiToAnthropicState = {
    messageId: randomId("msg"),
    requestedModel,
    started: false,
    finished: false,
    nextBlockIndex: 0,
    textBlockIndex: null,
    toolBlocks: new Map<number, number>(),
    stopReason: "end_turn",
    inputTokens: 0,
    outputTokens: 0,
  }
  return transformSseDataLines(
    upstream,
    (payload, controller) => handleOpenAiDataLine(state, payload, controller),
    (controller) => emitAnthropicFinish(state, controller),
  )
}

interface AnthropicToOpenAiState {
  readonly completionId: string
  readonly created: number
  readonly requestedModel: string
  sentRole: boolean
  doneSent: boolean
  toolIndex: number
  readonly blockToToolIdx: Map<number, number>
}

function emitOpenAiChunk(
  state: AnthropicToOpenAiState,
  controller: ReadableStreamDefaultController<Uint8Array>,
  delta: JsonRecord,
  finishReason: string | null = null,
): void {
  controller.enqueue(
    formatOpenAiSse({
      id: state.completionId,
      object: "chat.completion.chunk",
      created: state.created,
      model: state.requestedModel,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    }),
  )
}

function ensureOpenAiRoleSent(
  state: AnthropicToOpenAiState,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  if (state.sentRole) return
  state.sentRole = true
  emitOpenAiChunk(state, controller, { role: "assistant", content: "" })
}

function handleAnthropicDataLine(
  state: AnthropicToOpenAiState,
  payload: string,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  const parsed = safeJsonParse(payload)
  if (!isRecord(parsed)) return
  const type = parsed.type
  if (type === "message_start") {
    ensureOpenAiRoleSent(state, controller)
    return
  }
  if (type === "content_block_start" && isRecord(parsed.content_block)) {
    ensureOpenAiRoleSent(state, controller)
    const block = parsed.content_block
    if (block.type === "tool_use" && typeof block.name === "string") {
      state.toolIndex++
      if (typeof parsed.index === "number") state.blockToToolIdx.set(parsed.index, state.toolIndex)
      emitOpenAiChunk(state, controller, {
        tool_calls: [
          {
            index: state.toolIndex,
            id: typeof block.id === "string" ? block.id : randomId("call"),
            type: "function",
            function: { name: block.name, arguments: "" },
          },
        ],
      })
    }
    return
  }
  if (type === "content_block_delta" && isRecord(parsed.delta)) {
    ensureOpenAiRoleSent(state, controller)
    const delta = parsed.delta
    if (delta.type === "text_delta" && typeof delta.text === "string") {
      emitOpenAiChunk(state, controller, { content: delta.text })
    } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
      const idx =
        typeof parsed.index === "number" ? (state.blockToToolIdx.get(parsed.index) ?? Math.max(0, state.toolIndex)) : 0
      emitOpenAiChunk(state, controller, {
        tool_calls: [{ index: idx, function: { arguments: delta.partial_json } }],
      })
    }
    return
  }
  if (type === "message_delta" && isRecord(parsed.delta) && parsed.delta.stop_reason) {
    emitOpenAiChunk(state, controller, {}, mapAnthropicStopReason(parsed.delta.stop_reason))
    return
  }
  if (type === "message_stop" && !state.doneSent) {
    state.doneSent = true
    controller.enqueue(formatOpenAiSse("[DONE]"))
  }
}

export function anthropicSseToOpenAiSse(
  upstream: ReadableStream<Uint8Array>,
  requestedModel: string,
): ReadableStream<Uint8Array> {
  const state: AnthropicToOpenAiState = {
    completionId: randomId("chatcmpl"),
    created: Math.floor(Date.now() / 1000),
    requestedModel,
    sentRole: false,
    doneSent: false,
    toolIndex: -1,
    blockToToolIdx: new Map<number, number>(),
  }
  return transformSseDataLines(
    upstream,
    (payload, controller) => handleAnthropicDataLine(state, payload, controller),
    (controller) => {
      if (!state.doneSent) {
        state.doneSent = true
        controller.enqueue(formatOpenAiSse("[DONE]"))
      }
    },
  )
}
