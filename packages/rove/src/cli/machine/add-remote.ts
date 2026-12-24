import { remoteControlSocketPath } from "@sma1lboy/rove-core/env.ts"
import { RemoteExecHost, type RemoteSpec } from "@sma1lboy/rove-core/exec/exec-host.ts"
import {
  getKeychainPassword,
  isKeychainSupported,
  remoteKeychainRef,
  setKeychainPassword,
} from "@sma1lboy/rove-core/exec/keychain.ts"
import { promptHidden } from "@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts"
import { hasHelpFlag, matchFlagValue, parseStrictInt } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { addRemoteRepo, isRemoteProjectsEnabled } from "@sma1lboy/rove-core/state/repos/repos.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export interface ParsedFlags {
  host?: string
  user?: string
  path?: string
  port?: number
  key?: { present: true; path?: string }
  password?: true
}

export const USAGE = `Usage: ${CLI_NAME} add --remote --host <host> --user <user> --path <basePath>
                [--port N] [--key [path] | --password]

Register an experimental SSH-backed project. Worktrees are created on <host>
under <basePath>; Hosted PTY engine launch over SSH is not implemented yet.
Choose ONE auth: --key [path] (ssh-agent when path omitted) or --password
(macOS only; prompted and stored in Keychain, never in state.json).
`

export function parseRemoteFlags(args: readonly string[]): ParsedFlags {
  const f: ParsedFlags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "--help" || a === "-h") {
      process.stdout.write(USAGE)
      process.exit(0)
    }
    const hostMatch = matchFlagValue(args, i, ["--host"])
    if (hostMatch.matched) {
      f.host = hostMatch.value
      i = hostMatch.nextIndex
      continue
    }
    const userMatch = matchFlagValue(args, i, ["--user"])
    if (userMatch.matched) {
      f.user = userMatch.value
      i = userMatch.nextIndex
      continue
    }
    const pathMatch = matchFlagValue(args, i, ["--path"])
    if (pathMatch.matched) {
      f.path = pathMatch.value
      i = pathMatch.nextIndex
      continue
    }
    const portMatch = matchFlagValue(args, i, ["--port"])
    if (portMatch.matched) {
      const n = parseStrictInt(portMatch.value, { min: 1, max: 65535 })
      if (n === undefined) fail(`invalid --port "${portMatch.value}"`)
      f.port = n
      i = portMatch.nextIndex
      continue
    }
    if (a?.startsWith("--key=")) {
      const val = a.slice("--key=".length)
      f.key = val ? { present: true, path: val } : { present: true }
      continue
    }
    if (a === "--key") {
      const next = args[i + 1]
      if (next && !next.startsWith("-")) {
        f.key = { present: true, path: next }
        i++
      } else {
        f.key = { present: true }
      }
      continue
    }
    if (a === "--password") {
      f.password = true
      continue
    }
    fail(`unknown flag "${a}"`)
  }
  return f
}

function fail(msg: string): never {
  process.stderr.write(`${CLI_NAME} add --remote: ${msg}\n\n${USAGE}`)
  process.exit(2)
}

function failRuntime(msg: string): never {
  process.stderr.write(`${CLI_NAME} add --remote: ${msg}\n`)
  process.exit(1)
}

export async function runAddRemote(args: readonly string[]): Promise<void> {
  if (hasHelpFlag(args)) {
    process.stdout.write(USAGE)
    return
  }
  if (!isRemoteProjectsEnabled()) {
    failRuntime(
      "remote projects are experimental and disabled — enable Settings → Dev → Experimental → Remote projects first",
    )
  }
  const f = parseRemoteFlags(args)
  if (!f.host) fail("--host is required")
  if (!f.user) fail("--user is required")
  if (!f.path) fail("--path (remote base path) is required")
  if (f.key && f.password) fail("choose ONE of --key or --password, not both")
  if (!f.key && !f.password) fail("an auth method is required: --key [path] or --password")

  let auth: Parameters<typeof addRemoteRepo>[0]["auth"]
  if (f.password) {
    if (!isKeychainSupported()) failRuntime("--password needs the macOS keychain (unsupported on this platform)")
    const ref = remoteKeychainRef(f.host, f.user, f.port)
    const pw = await promptHidden(`Password for ${f.user}@${f.host}: `)
    if (pw.length === 0) failRuntime("empty password")
    if (!setKeychainPassword(ref, pw)) failRuntime("failed to store the password in the keychain")
    auth = { kind: "password", keychainRef: ref }
  } else {
    auth = { kind: "key", keyPath: f.key?.path }
  }

  const { key, added } = addRemoteRepo({ host: f.host, user: f.user, port: f.port, basePath: f.path, auth })
  console.log(added ? `added remote project ${key} (base ${f.path})` : `updated remote project ${key} (base ${f.path})`)

  await probe(f, auth)
}

async function probe(f: ParsedFlags, auth: Parameters<typeof addRemoteRepo>[0]["auth"]): Promise<void> {
  if (auth.kind === "password" && !isKeychainSupported()) return
  const runtimeAuth: RemoteSpec["auth"] =
    auth.kind === "key"
      ? { kind: "key", keyPath: auth.keyPath }
      : { kind: "password", getPassword: () => getKeychainPassword(auth.keychainRef) }
  const spec: RemoteSpec = {
    host: f.host!,
    user: f.user!,
    port: f.port,
    auth: runtimeAuth,
    controlPath: remoteControlSocketPath(f.host!, f.user!, f.port),
  }
  process.stdout.write("checking connection… ")
  try {
    const host = new RemoteExecHost(spec)
    const r = await host.run(["test", "-d", f.path!])
    if (r.exitCode === 0) console.log("ok")
    else console.log(`reachable, but base path "${f.path}" is not a directory (you can create it later)`)
  } catch (err) {
    console.log(`could not connect (${errorMessage(err)})`)
    console.log("the project is saved; fix the host/credentials and it will connect on first use.")
  }
}
