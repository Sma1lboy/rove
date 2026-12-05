import { spawn } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"

const DIAG_RE = /^([^\s(]+)\((\d+),(\d+)\):\s*error\s+(TS\d+):/gm

export function extractDiagnosticKeys(output) {
  const keys = new Set()
  const text = String(output ?? "").replace(/\r\n/g, "\n")
  for (const m of text.matchAll(DIAG_RE)) {
    const file = m[1].replaceAll("\\", "/").replace(/^\.\//, "")
    keys.add(`${file}(${m[2]},${m[3]}): ${m[4]}`)
  }
  return [...keys].sort()
}

export function compareTypecheckResults(pkg, tscRes, tsgoRes) {
  const tscSet = new Set(tscRes.diagnostics)
  const tsgoSet = new Set(tsgoRes.diagnostics)
  const tscOnly = tscRes.diagnostics.filter((d) => !tsgoSet.has(d))
  const tsgoOnly = tsgoRes.diagnostics.filter((d) => !tscSet.has(d))
  const statusMismatch = tscRes.ok !== tsgoRes.ok
  const diverged = statusMismatch || tscOnly.length > 0 || tsgoOnly.length > 0
  return { pkg, diverged, statusMismatch, tscOnly, tsgoOnly }
}

export function appendDivergenceLog(logPath, diff, tscRes, tsgoRes) {
  mkdirSync(dirname(logPath), { recursive: true })
  const lines = [
    `=== ${new Date().toISOString()} | ${diff.pkg} ===`,
    `tsc:  ${tscRes.ok ? "PASS" : "FAIL"} (${tscRes.diagnostics.length} diagnostics)`,
    `tsgo: ${tsgoRes.ok ? "PASS" : "FAIL"} (${tsgoRes.diagnostics.length} diagnostics)`,
  ]
  if (diff.tscOnly.length) lines.push(`tsc-only:\n  ${diff.tscOnly.join("\n  ")}`)
  if (diff.tsgoOnly.length) lines.push(`tsgo-only:\n  ${diff.tsgoOnly.join("\n  ")}`)
  lines.push("")
  appendFileSync(logPath, `${lines.join("\n")}\n`)
}

function runCmd(cmd, args, cwd) {
  return new Promise((done) => {
    const chunks = []
    const child = spawn(cmd, args, { cwd, env: process.env })
    child.stdout.on("data", (d) => chunks.push(d))
    child.stderr.on("data", (d) => chunks.push(d))
    child.on("error", (err) => {
      const output = `${Buffer.concat(chunks).toString("utf8")}\n${err.message}`
      done({ ok: false, output, diagnostics: extractDiagnosticKeys(output) })
    })
    child.on("close", (code) => {
      const output = Buffer.concat(chunks).toString("utf8")
      done({ ok: code === 0, output, diagnostics: extractDiagnosticKeys(output) })
    })
  })
}

export function tsgoBinary(root) {
  const bin = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsgo.cmd" : "tsgo")
  return existsSync(bin) ? bin : null
}

export async function runDualTypecheck({ root, manifests, pkgs, logWriter }) {
  const dirByName = new Map(Object.entries(manifests).map(([dir, pkg]) => [pkg?.name, dir]))
  const tsgoBin = tsgoBinary(root)
  const divergenceLog = join(root, ".scratch", "tsgo-divergence.log")
  const tscBin = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc")

  const perPkg = await Promise.all(
    pkgs.map(async (pkgName) => {
      const dir = dirByName.get(pkgName)
      if (!dir) return { pkgName, ok: false, output: `unknown typecheck package: ${pkgName}\n` }
      const pkgCwd = join(root, "packages", dir)
      const tscCmd = existsSync(tscBin) ? [tscBin, ["--noEmit"]] : ["bun", ["x", "tsc", "--noEmit"]]
      const tsgoPromise = tsgoBin
        ? runCmd(tsgoBin, ["--noEmit", "--incremental", "false"], pkgCwd)
        : Promise.resolve({ ok: false, output: "tsgo binary missing in node_modules/.bin\n", diagnostics: [] })
      const [tscRes, tsgoRes] = await Promise.all([runCmd(tscCmd[0], tscCmd[1], pkgCwd), tsgoPromise])
      const diff = compareTypecheckResults(pkgName, tscRes, tsgoRes)
      if (diff.diverged) {
        appendDivergenceLog(divergenceLog, diff, tscRes, tsgoRes)
        process.stderr.write(
          `\n⚠ TSGO DIVERGENCE (${pkgName}): tsc=${tscRes.ok ? "PASS" : "FAIL"}(${tscRes.diagnostics.length}) vs tsgo=${tsgoRes.ok ? "PASS" : "FAIL"}(${tsgoRes.diagnostics.length}) — appended to .scratch/tsgo-divergence.log\n`,
        )
      }
      const ok = tscRes.ok && tsgoRes.ok
      let out = ""
      if (!tscRes.ok) out += `[tsc ${pkgName}]\n${tscRes.output}\n`
      if (!tsgoRes.ok) out += `[tsgo ${pkgName}]\n${tsgoRes.output}\n`
      return { pkgName, ok, output: out, diverged: diff.diverged }
    }),
  )

  for (const r of perPkg) {
    if (r.output) logWriter(r.output)
  }
  return perPkg
}
