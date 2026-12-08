import { spawn } from "node:child_process"
import type { HeadlessAsk, HeadlessMode, HeadlessRunner } from "../headless/live.ts"
import { pickAutoApproveOption } from "./bridge-runner.ts"
import { AcpClient } from "./client.ts"
import { type AcpNewSessionResult, type AcpSessionUpdate, extractAcpText } from "./protocol.ts"

export interface AcpHeadlessArgs {
  readonly resume?: string
  readonly model?: string
  readonly mode: HeadlessMode
  readonly prompt?: string
}

const BYPASS = "--dangerously-skip-permissions"
const RESUME = new Set(["--conversation", "-r", "--resume"])
const PROMPT = new Set(["-i", "-p", "--prompt"])

export function parseAcpHeadlessArgs(argv: readonly string[]): AcpHeadlessArgs {
  const words: string[] = []
  let resume: string | undefined
  let model: string | undefined
  let prompt: string | undefined
  let mode: HeadlessMode = "default"
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === BYPASS) mode = "bypassPermissions"
    else if (RESUME.has(arg)) resume = argv[++i]
    else if (arg === "--model" || arg === "-m") model = argv[++i]
    else if (PROMPT.has(arg)) prompt = argv[++i]
    else if (arg === "--effort") i++
    else if (!arg.startsWith("-")) words.push(arg)
  }
  const text = prompt ?? (words.length > 0 ? words.join(" ") : undefined)
  return {
    ...(resume ? { resume } : {}),
    ...(model ? { model } : {}),
    mode,
    ...(text ? { prompt: text } : {}),
  }
}

const acpMode = (mode: HeadlessMode): string =>
  mode === "acceptEdits" ? "accept-edits" : mode === "bypassPermissions" ? "auto" : mode

interface Question {
  readonly question?: string
  readonly options?: readonly unknown[]
}

function questionsOf(update: AcpSessionUpdate): readonly Question[] {
  const input = (update.rawInput ?? update.args) as { questions?: unknown } | undefined
  return Array.isArray(input?.questions) ? (input.questions as Question[]) : []
}

const optionLabel = (option: unknown): string =>
  typeof option === "string" ? option : String((option as { label?: unknown } | null)?.label ?? "")

export function acpHeadless(command: readonly string[]): HeadlessRunner {
  return async (argv, host) => {
    const args = parseAcpHeadlessArgs(argv)
    const [bin = "", ...rest] = command
    const child = spawn(bin, rest, { cwd: host.cwd, stdio: ["pipe", "pipe", "pipe"] })
    const done = new Promise<void>((resolve, reject) => {
      child.on("error", reject)
      child.on("exit", (code) => (code ? reject(new Error(`${bin} exited with code ${code}`)) : resolve()))
    })
    let mode = args.mode
    let model: string | null = args.model ?? null
    let session = ""
    let replaying = false
    let asked: readonly Question[] = []
    const tools = new Set<string>()
    let reply = ""

    const client = new AcpClient(child.stdout, child.stdin, {
      onUpdate: (_sid, update) => {
        if (replaying) return
        const kind = update.sessionUpdate
        if (kind === "agent_message_chunk") {
          const text = extractAcpText(update.content)
          reply += text
          host.stream(text)
        } else if (kind === "tool_call" || kind === "tool_call_update") {
          const id = String(update.toolCallId ?? "")
          if (update.name === "ask_question") {
            if (!tools.has(id)) asked = questionsOf(update)
            tools.add(id)
          } else if (kind === "tool_call" && !tools.has(id)) {
            tools.add(id)
            host.tool(String(update.title ?? update.name ?? "tool"))
          } else if (update.status === "completed" || update.status === "failed") host.tool(null)
        } else if (kind === "current_mode_update" && mode !== "bypassPermissions") {
          const id = String(update.currentModeId ?? "")
          const back = id === "accept-edits" ? "acceptEdits" : id
          if (["default", "acceptEdits", "auto", "plan"].includes(back)) {
            mode = back as HeadlessMode
            host.update({ mode })
          }
        } else if (kind === "current_model_update") {
          const next =
            typeof update.currentModelId === "string"
              ? update.currentModelId
              : typeof update.modelId === "string"
                ? update.modelId
                : ""
          if (next && next !== model) {
            model = next
            host.update({ model })
          }
        }
      },
      onPermissionRequest: async (params) => {
        if (mode === "bypassPermissions") return pickAutoApproveOption(params.options)
        const key = await host.ask({
          id: String(params.toolCall?.toolCallId ?? Date.now()),
          title: params.toolCall?.title ?? params.toolCall?.name ?? "Allow this?",
          body: [],
          options: params.options.map((o) => ({ key: o.optionId, label: o.name })),
        })
        return params.options.some((o) => o.optionId === key)
          ? { outcome: "selected", optionId: key }
          : { outcome: "cancelled" }
      },
    })
    child.stderr.resume()

    await client.initialize()
    const syncModels = (res: AcpNewSessionResult | undefined): void => {
      const available = res?.models?.availableModels ?? []
      const models = available
        .filter((m) => typeof m.modelId === "string" && m.modelId)
        .map((m) => ({ id: m.modelId, ...(m.name ? { label: m.name } : {}) }))
      if (!model && typeof res?.models?.currentModelId === "string" && res.models.currentModelId)
        model = res.models.currentModelId
      if (models.length > 0 || model)
        host.update({ ...(models.length > 0 ? { models } : {}), ...(model ? { model } : {}) })
    }
    const open = async (resume?: string): Promise<void> => {
      let opened: AcpNewSessionResult | undefined
      if (resume) {
        replaying = true
        try {
          opened = await client.loadSession(resume, host.cwd)
        } finally {
          replaying = false
        }
        session = resume
      } else {
        opened = await client.newSession(host.cwd)
        session = opened.sessionId
      }
      host.session(session)
      syncModels(opened)
      await client.request("session/set_mode", { sessionId: session, modeId: acpMode(mode) }).catch(() => {})
      if (model && model !== opened?.models?.currentModelId) {
        const want = model
        try {
          await client.setModel(session, want)
          host.update({ model: want, modelError: null })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          model = opened?.models?.currentModelId ?? null
          host.note(`model "${want}" not applied: ${msg}`)
          host.update({ ...(model ? { model } : {}), modelError: `Model "${want}" is not available: ${msg}` })
        }
      }
    }
    await open(args.resume).catch(async (err) => {
      if (!args.resume) throw err
      host.note(`could not resume ${args.resume}: ${err instanceof Error ? err.message : String(err)}`)
      await open()
    })

    const ask = (questions: readonly Question[]): void => {
      const [q] = questions
      if (!q) return
      const labels = (q.options ?? []).map(optionLabel).filter(Boolean)
      const card: HeadlessAsk = {
        id: `ask-${Date.now()}`,
        title: String(q.question ?? ""),
        body: [],
        options: [...labels.map((label, n) => ({ key: String(n), label })), { key: "deny", label: "Skip" }],
      }
      void host.ask(card).then((key) => {
        const label = labels[Number(key)]
        if (label) send(label)
      })
    }
    const send = (text: string): void => {
      host.turnStart()
      asked = []
      reply = ""
      const turn =
        text === "/clear"
          ? open().then(() => ({ stopReason: "end_turn" }))
          : client.prompt(session, text).then((result) => {
              host.settle(reply)
              return result
            })
      turn.then(
        (result) => {
          host.turnEnd(result.stopReason === "refusal" ? "refused" : undefined)
          if (asked.length > 0) ask(asked)
        },
        (err) => host.turnEnd(err instanceof Error ? err.message : String(err)),
      )
    }

    return {
      mode,
      model,
      ...(args.prompt ? { prompt: args.prompt } : {}),
      done,
      send,
      interrupt: async () => client.cancel(session),
      setMode: async (want) => {
        await client.request("session/set_mode", { sessionId: session, modeId: acpMode(want) })
        mode = want
      },
      setModel: async (want) => {
        await client.setModel(session, want)
        model = want
      },
      close: () => {
        client.close()
        child.kill()
      },
    }
  }
}
