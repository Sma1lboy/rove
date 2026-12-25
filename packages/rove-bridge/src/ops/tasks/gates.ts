import { BridgeError } from "../../transport/protocol.ts"
import { optText } from "../args.ts"
import { lookOf } from "../bots/chat.ts"
import type { Args, OpContext, OpSpec, OpTable } from "../types.ts"

const GATE_ID = /^(g-\d{1,9})(?:@([\w.-]{1,64}))?$/
const OPTION_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/
const TEXT_MAX = 4000
const DAEMON_CODE = /^(GATE_NOT_FOUND|GATE_NOT_OPEN|GATE_NOT_SKIPPABLE|BAD_OPTION): /

export function gateId(args: Args): { readonly id: string; readonly machine?: string } {
  const [, id, machine] = (typeof args.gateId === "string" && GATE_ID.exec(args.gateId)) || []
  if (!id) throw new BridgeError("BAD_ARGS", "gateId is not a gate id")
  return { id, ...(machine ? { machine } : {}) }
}

async function asked<T>(reply: Promise<T>): Promise<T> {
  try {
    return await reply
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const code = DAEMON_CODE.exec(message)?.[1]
    if (code) throw new BridgeError(code, message.replace(DAEMON_CODE, ""))
    throw err
  }
}

async function answer(args: Args, ctx: OpContext): Promise<unknown> {
  const { id, machine } = gateId(args)
  const option = args.option
  if (option !== undefined && option !== null && (typeof option !== "string" || !OPTION_KEY.test(option)))
    throw new BridgeError("BAD_ARGS", "option is not an option key")
  const text = optText(args, "text", TEXT_MAX)
  if (!option && !text) throw new BridgeError("BAD_ARGS", "answer needs an option or text")
  const look = args.look === undefined ? {} : { look: lookOf(args) }
  const res = await asked(
    ctx.api.rpc<{ delivered?: boolean; pending?: boolean }>(
      "gate.answer",
      {
        gateId: id,
        ...(option ? { option } : {}),
        ...(text ? { text } : {}),
        ...look,
        ...(args.background === true ? { background: true } : {}),
        by: "bridge",
      },
      machine,
    ),
  )
  return { delivered: res.delivered === true, ...(res.pending === true ? { pending: true } : {}) }
}

async function resend(args: Args, ctx: OpContext): Promise<unknown> {
  const { id, machine } = gateId(args)
  await asked(ctx.api.rpc("gate.resend", { gateId: id }, machine))
  return { pending: true }
}

const together = (name: "gate.skip" | "gate.unskip"): OpSpec => ({
  kind: "write",
  destructive: false,
  wraps: `rpc ${name}`,
  async run(args, ctx) {
    const given = Array.isArray(args.gateIds) ? args.gateIds.slice(0, 50) : []
    const gates = given.map((id) => gateId({ gateId: id }))
    const machine = gates[0]?.machine
    if (gates.length === 0 || gates.some((gate) => gate.machine !== machine))
      throw new BridgeError("BAD_ARGS", "gateIds must be questions of one computer")
    await asked(ctx.api.rpc(name, { gateIds: gates.map((gate) => gate.id) }, machine))
    return {}
  },
})

const gateAnswer: OpSpec = { kind: "write", destructive: false, wraps: "rpc gate.answer (by: bridge)", run: answer }

const gateResend: OpSpec = { kind: "write", destructive: false, wraps: "rpc gate.resend", run: resend }

export const GATE_OPS: OpTable = {
  "gate.answer": gateAnswer,
  "gate.resend": gateResend,
  "gate.skip": together("gate.skip"),
  "gate.unskip": together("gate.unskip"),
}
