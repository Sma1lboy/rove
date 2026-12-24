import { randomUUID } from "node:crypto"
import { setImmediate } from "node:timers"
import { type ExecHost, type ExecOpts, type ExecResult, remoteCommandText } from "./exec-host.ts"

const MOST_BYTES = 60_000
const MOST_AT_ONCE = 32
const MOST_TRIPS = 4
const NOT_RUN: ExecResult = { stdout: "", stderr: "not run", exitCode: -1 }

const NO_TEMP_DIR = 97

const SIDE_BY_SIDE = `d=$(mktemp -d) || exit ${NO_TEMP_DIR}
trap 'rm -rf "$d"' EXIT; trap 'exit 1' HUP INT TERM
t=$1; shift; i=0
for c; do i=$((i + 1)); { (eval "$c") > "$d/$i" 2> "$d/$i.err"; echo $? > "$d/$i.code"; } < /dev/null & done
wait; i=0
for c; do i=$((i + 1)); read -r code < "$d/$i.code"; cat "$d/$i"; printf '\\n%s %s\\n' "$t" "$code"
if [ -s "$d/$i.err" ]; then cat "$d/$i.err" >&2; fi; printf '\\n%s\\n' "$t" >&2; done`

function answers(out: ExecResult, mark: string, count: number): ExecResult[] {
  const parts = out.stdout.split(new RegExp(`\\n${mark} (\\d+)\\n`))
  const errors = out.stderr.split(`\n${mark}\n`)
  const lost = { ...out, stdout: "", exitCode: out.exitCode || -1 }
  return Array.from({ length: count }, (_, i) => {
    const code = parts[i * 2 + 1]
    return code === undefined ? lost : { stdout: parts[i * 2] ?? "", stderr: errors[i] ?? "", exitCode: Number(code) }
  })
}

interface Waiting {
  readonly argv: readonly string[]
  readonly opts: ExecOpts
  readonly text: string
  readonly settle: (result: ExecResult | Promise<ExecResult>) => void
}

export function joined(exec: ExecHost): ExecHost {
  if (!exec.isRemote) return exec
  let waiting: Waiting[] = []
  let trips = 0
  const line: (() => void)[] = []
  const go: ExecHost["run"] = async (argv, opts) => {
    if (trips < MOST_TRIPS) trips++
    else await new Promise<void>((next) => line.push(next))
    try {
      return await exec.run(argv, opts)
    } finally {
      const next = line.shift()
      if (next) next()
      else trips--
    }
  }
  const send = async (group: readonly Waiting[]): Promise<void> => {
    const [first] = group
    if (first && group.length === 1) return first.settle(go(first.argv, first.opts))
    const mark = randomUUID()
    const all = go(["sh", "-c", SIDE_BY_SIDE, "sh", mark, ...group.map(({ text }) => text)])
    const each = all.then((out) =>
      out.exitCode === NO_TEMP_DIR && out.stdout === ""
        ? Promise.all(group.map(({ argv, opts }) => go(argv, opts)))
        : answers(out, mark, group.length),
    )
    group.forEach(({ settle }, i) => settle(each.then((results) => results[i] ?? NOT_RUN)))
  }
  const flush = () => {
    let group: Waiting[] = []
    let size = 0
    for (const one of waiting) {
      const bytes = Buffer.byteLength(one.text)
      if (group.length === MOST_AT_ONCE || (group.length > 0 && size + bytes > MOST_BYTES)) {
        void send(group)
        group = []
        size = 0
      }
      group.push(one)
      size += bytes
    }
    waiting = []
    void send(group)
  }
  const run = (argv: readonly string[], opts: ExecOpts = {}): Promise<ExecResult> => {
    if (opts.signal || opts.onStdout || opts.onStderr) return exec.run(argv, opts)
    return new Promise((settle) => {
      if (waiting.length === 0) setImmediate(flush)
      waiting.push({ argv, opts, text: remoteCommandText(argv, opts), settle })
    })
  }
  return Object.create(exec, { run: { value: run } }) as ExecHost
}

export interface TripStep {
  readonly run: (exec: ExecHost) => Promise<ExecResult>
  readonly soft?: boolean
}

export const outputOf = (step: number): string => `\0${step}\0`
const OUTPUT = /\0(\d+)\0/g

const stops = (step: TripStep, result: ExecResult) => result.exitCode !== 0 && !step.soft

async function oneByOne(exec: ExecHost, steps: readonly TripStep[]): Promise<ExecResult[]> {
  const done: ExecResult[] = []
  const fill = (text: string) => text.replace(OUTPUT, (_, i: string) => done[Number(i)]?.stdout.trimEnd() ?? "")
  const run: ExecHost["run"] = (argv, opts = {}) => {
    const env = opts.env && Object.fromEntries(Object.entries(opts.env).map(([key, value]) => [key, fill(value)]))
    return exec.run(argv.map(fill), { ...opts, ...(env ? { env } : {}) })
  }
  const host = Object.create(exec, { run: { value: run } }) as ExecHost
  for (const step of steps) {
    const result = await step.run(host)
    done.push(result)
    if (stops(step, result)) break
  }
  return steps.map((_, i) => done[i] ?? NOT_RUN)
}

export async function inOrder(exec: ExecHost, steps: readonly TripStep[]): Promise<ExecResult[]> {
  if (!exec.isRemote) return oneByOne(exec, steps)
  const texts: string[] = []
  const settles: ((result: ExecResult) => void)[] = []
  const run: ExecHost["run"] = (argv, opts) =>
    new Promise((settle) => {
      texts.push(remoteCommandText(argv, opts))
      settles.push(settle)
    })
  const host = Object.create(exec, { run: { value: run } }) as ExecHost
  const results = steps.map((step) => step.run(host))
  const all = Promise.all(results)
  all.catch(() => undefined)
  if (texts.length !== steps.length) {
    for (const settle of settles) settle(NOT_RUN)
    await all
    throw new Error("a step of a trip has to start exactly one command")
  }
  if (Buffer.byteLength(texts.join("")) > MOST_BYTES) {
    for (const settle of settles) settle(NOT_RUN)
    await all
    return oneByOne(exec, steps)
  }
  const mark = randomUUID()
  const used = new Set(texts.flatMap((text) => [...text.matchAll(OUTPUT)].map((found) => Number(found[1]))))
  const script = texts
    .map((text, i) => {
      const command = `(${text.replace(OUTPUT, (_, n: string) => `'"$v${n}"'`)}\n) < /dev/null`
      const kept = used.has(i) ? `v${i}=$( ${command}); c=$?; printf '%s\\n' "$v${i}"` : `${command}; c=$?`
      const stop = steps[i]?.soft ? "" : "; [ $c = 0 ] || exit 0"
      return `${kept}; printf '\\n%s %s\\n' ${mark} $c; printf '\\n%s\\n' ${mark} >&2${stop}`
    })
    .join("\n")
  const out = await exec.run(["sh", "-c", script])
  const stopped = out.exitCode === 0 ? NOT_RUN : undefined
  answers(out, mark, steps.length).forEach((result, i) => {
    const missing = result.exitCode === -1 && result.stdout === ""
    settles[i]?.(missing && stopped ? stopped : result)
  })
  return all
}
