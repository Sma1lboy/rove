import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export function fakeSsh(base: string, from: string, to: string): string {
  const bin = join(base, "bin")
  mkdirSync(bin)
  const script = [
    "#!/bin/sh",
    "for last; do :; done",
    'case "$last" in check|-fN) exit 0;; esac',
    `[ -e '${base}/cut' ] && exit 255`,
    `printf '%s\\n' "$last" >> '${base}/sent.log'`,
    `out=$(mktemp '${base}/reply.XXXXXX')`,
    `sh -c "$(printf '%s' "$last" | sed 's|${from}|${to}|g')" > "$out"`,
    "code=$?",
    `wc -c < "$out" >> '${base}/answered.log'`,
    `sed 's|${to}|${from}|g' "$out"`,
    "exit $code",
  ]
  writeFileSync(join(bin, "ssh"), `${script.join("\n")}\n`, { mode: 0o755 })
  return bin
}
