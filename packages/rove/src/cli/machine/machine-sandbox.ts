import { createInterface } from "node:readline"
import { promptHidden } from "@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts"
import { getMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  SANDBOX_PROVIDERS,
  type SandboxProvider,
  type SandboxSize,
  createSandboxMachine,
  disposeSandboxMachine,
  isSandboxProvider,
  isSandboxSize,
  pruneSandboxMachines,
  sandboxKeyHint,
  sandboxLabel,
  sandboxStatus,
  saveSandboxKey,
  setSandboxGithub,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI = `${ROVE_PRODUCT_NAME} machine sandbox`

export const SANDBOX_USAGE = [
  "  sandbox new <e2b|daytona> [--size small|medium|large]  Open a cloud sandbox and register it as a machine",
  "  sandbox list            The sandboxes that are running",
  "  sandbox close <alias>   Kill a sandbox and forget its machine (what its sessions left there is gone)",
  "  sandbox login <e2b|daytona>  Save a provider key here (checked with the provider first; read from stdin when not a terminal)",
  "  sandbox github <allow|deny>  Whether new sandboxes get this machine's `gh auth token` as GH_TOKEN",
]

export const GITHUB_QUESTION =
  "Pass this machine's GitHub login (the token `gh auth token` prints) into each new E2B and Daytona sandbox as GH_TOKEN, so private repos clone and branches push there? Anyone with access to the sandbox can read it."

export async function machineSandbox(
  argv: readonly string[],
  usageError: (message: string) => never,
  fail: (message: string) => never,
): Promise<void> {
  const [verb, arg, ...extra] = argv
  if (verb !== "new" && extra.length > 0) usageError(`sandbox ${verb}: unexpected argument "${extra[0]}"`)
  const providers = SANDBOX_PROVIDERS.join(" or ")
  const provider = (what: string): SandboxProvider => {
    if (!isSandboxProvider(arg)) usageError(`sandbox ${what} needs a provider: ${providers}`)
    return arg
  }
  if (verb === "new") {
    const chosen = provider("new")
    let size: SandboxSize | undefined
    const rest = extra
    while (rest.length > 0) {
      const flag = rest.shift() as string
      const eq = flag.indexOf("=")
      const name = eq === -1 ? flag : flag.slice(0, eq)
      if (name === "--size") {
        const value = eq === -1 ? rest.shift() : flag.slice(eq + 1)
        if (!isSandboxSize(value)) usageError("--size takes small, medium or large")
        size = value
        continue
      }
      usageError(`sandbox new: unexpected argument "${flag}"`)
    }
    if (size && chosen === "e2b") usageError("--size only applies to Daytona sandboxes")
    try {
      const entry = await createSandboxMachine({
        provider: chosen,
        ...(size ? { size } : {}),
        onProgress: (line) => process.stderr.write(`${CLI}: ${line}\n`),
      })
      process.stdout.write(`${entry.alias}\n`)
      process.stderr.write(
        `${CLI}: ${entry.alias} is up. Start sessions in it with \`${ROVE_PRODUCT_NAME} api add --workspace-on ${entry.alias} --clone …\`; it closes when the last one is deleted or with \`${CLI} close ${entry.alias}\`, and ${chosen === "daytona" ? "stops after an hour without use, keeping its files for a day" : "after an hour without use"}. ${sandboxLabel(chosen)} bills for it until it closes.\n`,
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
    const config = getMachine(arg)
    if (!config?.sandbox) fail(`no sandbox machine named "${arg}"`)
    const label = isSandboxProvider(config?.sandbox?.provider) ? sandboxLabel(config.sandbox.provider) : "The provider"
    await disposeSandboxMachine(arg).catch((err: unknown) =>
      fail(
        `${err instanceof Error ? err.message : String(err)} — ${label} may still be charging you until you close the sandbox in its dashboard`,
      ),
    )
    process.stdout.write(`${CLI}: closed ${arg}\n`)
    return
  }
  if (verb === "login") {
    const chosen = provider("login")
    const label = sandboxLabel(chosen)
    const key = await readKey(`${label} API key (${sandboxKeyHint(chosen)}): `)
    try {
      await saveSandboxKey(chosen, key)
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
    }
    process.stdout.write(`${CLI}: ${label} accepted the key; saved for this user only\n`)
    if (sandboxStatus(chosen).github !== null) return
    if (!process.stdin.isTTY) {
      process.stdout.write(
        `${CLI}: new sandboxes do not get this machine's GitHub login; \`${CLI} github allow\` passes it\n`,
      )
      return
    }
    const allow = await confirm(`${GITHUB_QUESTION} [y/N] `)
    for (const one of SANDBOX_PROVIDERS) setSandboxGithub(one, allow)
    process.stdout.write(`${CLI}: ${allow ? "new sandboxes get GH_TOKEN" : "new sandboxes get no GitHub login"}\n`)
    return
  }
  if (verb === "github") {
    if (arg !== "allow" && arg !== "deny") usageError("sandbox github takes allow or deny")
    for (const one of SANDBOX_PROVIDERS) setSandboxGithub(one, arg === "allow")
    process.stdout.write(
      `${CLI}: ${arg === "allow" ? "new sandboxes get this machine's `gh auth token` as GH_TOKEN" : "new sandboxes get no GitHub login"}\n`,
    )
    return
  }
  usageError(`sandbox takes new, list, close, login or github (got "${verb ?? ""}")`)
}

async function readKey(question: string): Promise<string> {
  if (process.stdin.isTTY) return (await promptHidden(question)).trim()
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
