import { createInterface } from "node:readline"
import { promptHidden } from "@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts"
import { getMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  SANDBOX_PROVIDERS,
  createSandboxMachine,
  disposeSandboxMachine,
  e2bStatus,
  pruneSandboxMachines,
  saveE2bKey,
  setE2bGithub,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI = `${ROVE_PRODUCT_NAME} machine sandbox`

export const SANDBOX_USAGE = [
  "  sandbox new e2b         Open an E2B sandbox and register it as a machine (sessions pick it like any machine)",
  "  sandbox list            The sandboxes that are running",
  "  sandbox close <alias>   Kill a sandbox and forget its machine (what its sessions left there is gone)",
  "  sandbox login e2b       Save an E2B key here (checked with E2B first; read from stdin when not a terminal)",
  "  sandbox github <allow|deny>  Whether new sandboxes get this machine's `gh auth token` as GH_TOKEN",
]

export const GITHUB_QUESTION =
  "Pass this machine's GitHub login (the token `gh auth token` prints) into each new E2B sandbox as GH_TOKEN, so private repos clone there? Anyone with access to the sandbox can read it."

export async function machineSandbox(
  argv: readonly string[],
  usageError: (message: string) => never,
  fail: (message: string) => never,
): Promise<void> {
  const [verb, arg, ...extra] = argv
  if (extra.length > 0) usageError(`sandbox ${verb}: unexpected argument "${extra[0]}"`)
  const provider = () => {
    if (!SANDBOX_PROVIDERS.includes(arg as never)) usageError(`sandbox ${verb} needs a provider: e2b`)
  }
  if (verb === "new") {
    provider()
    try {
      const entry = await createSandboxMachine({ onProgress: (line) => process.stderr.write(`${CLI}: ${line}\n`) })
      process.stdout.write(`${entry.alias}\n`)
      process.stderr.write(
        `${CLI}: ${entry.alias} is up. Start sessions in it with \`${ROVE_PRODUCT_NAME} api add --workspace-on ${entry.alias} --clone …\`; it closes when the last one is deleted, after an hour without use, or with \`${CLI} close ${entry.alias}\`.\n`,
      )
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
    return
  }
  if (verb === "list") {
    if (arg !== undefined) usageError(`sandbox list takes no arguments (got "${arg}")`)
    const running = await pruneSandboxMachines().catch((err: unknown) => fail(String(err)))
    if (running.length === 0) process.stdout.write("No sandboxes running.\n")
    for (const m of running) process.stdout.write(`${m.alias}  ${m.sandbox?.provider}  ${m.sandbox?.id}\n`)
    return
  }
  if (verb === "close") {
    if (!arg) usageError("sandbox close needs a sandbox machine's alias (see `sandbox list`)")
    if (!getMachine(arg)?.sandbox) fail(`no sandbox machine named "${arg}"`)
    await disposeSandboxMachine(arg).catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)))
    process.stdout.write(`${CLI}: closed ${arg}\n`)
    return
  }
  if (verb === "login") {
    provider()
    const key = await readKey()
    try {
      await saveE2bKey(key)
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
    process.stdout.write(`${CLI}: E2B accepted the key; saved for this user only\n`)
    if (e2bStatus().github !== null) return
    if (!process.stdin.isTTY) {
      process.stdout.write(
        `${CLI}: new sandboxes do not get this machine's GitHub login; \`${CLI} github allow\` passes it\n`,
      )
      return
    }
    const allow = await confirm(`${GITHUB_QUESTION} [y/N] `)
    setE2bGithub(allow)
    process.stdout.write(`${CLI}: ${allow ? "new sandboxes get GH_TOKEN" : "new sandboxes get no GitHub login"}\n`)
    return
  }
  if (verb === "github") {
    if (arg !== "allow" && arg !== "deny") usageError("sandbox github takes allow or deny")
    setE2bGithub(arg === "allow")
    process.stdout.write(
      `${CLI}: ${arg === "allow" ? "new sandboxes get this machine's `gh auth token` as GH_TOKEN" : "new sandboxes get no GitHub login"}\n`,
    )
    return
  }
  usageError(`sandbox takes new, list, close, login or github (got "${verb ?? ""}")`)
}

async function readKey(): Promise<string> {
  if (process.stdin.isTTY) return (await promptHidden("E2B API key (https://e2b.dev/dashboard?tab=keys): ")).trim()
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
  return Buffer.concat(chunks).toString("utf8").trim()
}

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^y(es)?$/i.test((await new Promise<string>((done) => rl.question(question, done))).trim())
  } finally {
    rl.close()
  }
}
