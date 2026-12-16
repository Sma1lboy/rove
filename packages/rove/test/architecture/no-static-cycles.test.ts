import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../..", import.meta.url))
const PACKAGES = join(ROOT, "packages")
const SKIP_DIRS = new Set(["node_modules", "dist", "vendor", "refs", "generated", ".source"])
const SOURCE_FILE = /\.(ts|tsx|mts|js|mjs)$/
const TEST_FILE = /(\.test\.|\.spec\.|\/test\/|\/tests\/|\/e2e\/|__tests__)/
const RESOLVE_EXTS = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", "/index.ts", "/index.tsx", "/index.js", "/index.mjs"]

type ExportTarget = string | { bun?: string; import?: string; default?: string; types?: string }
type WorkspacePackage = {
  dir: string
  name: string
  exports?: Record<string, ExportTarget>
}

const toRel = (file: string) => relative(ROOT, file).replaceAll("\\", "/")

function loadPackages(): WorkspacePackage[] {
  const pkgs: WorkspacePackage[] = []
  for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(PACKAGES, entry.name)
    const manifestPath = join(dir, "package.json")
    if (!existsSync(manifestPath)) continue
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name?: string
      exports?: Record<string, ExportTarget>
    }
    if (!manifest.name) continue
    pkgs.push({ dir, name: manifest.name, exports: manifest.exports })
  }
  return pkgs
}

function collectSourceFiles(pkgs: WorkspacePackage[]): string[] {
  const files: string[] = []

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full)
      } else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts") && !TEST_FILE.test(toRel(full))) {
        files.push(full)
      }
    }
  }

  for (const pkg of pkgs) {
    const src = join(pkg.dir, "src")
    if (existsSync(src)) walk(src)
  }

  return files
}

function createResolver(pkgs: WorkspacePackage[], fileSet: Set<string>) {
  const byName = new Map(pkgs.map((pkg) => [pkg.name, pkg]))
  const pkgOf = (file: string) => pkgs.find((pkg) => file.startsWith(`${pkg.dir}/`) || file.startsWith(`${pkg.dir}\\`))

  const tryFile = (base: string): string | null => {
    for (const ext of RESOLVE_EXTS) {
      const candidate = base + ext
      if (fileSet.has(candidate)) return candidate
    }
    for (const ext of [".ts", ".tsx"]) {
      const variant = base.replace(/\.js$/, ext)
      if (variant !== base && fileSet.has(variant)) return variant
    }
    return null
  }

  const pickTarget = (entry: ExportTarget | undefined): string | null => {
    if (!entry) return null
    if (typeof entry === "string") return entry
    return entry.bun ?? entry.import ?? entry.default ?? entry.types ?? null
  }

  const resolveExport = (pkg: WorkspacePackage, sub: string): string | null => {
    const exportsMap = pkg.exports
    const key = sub ? `./${sub}` : "."
    if (exportsMap && typeof exportsMap === "object") {
      let target = pickTarget(exportsMap[key])
      if (!target) {
        for (const [pattern, value] of Object.entries(exportsMap)) {
          if (pattern.endsWith("*") && key.startsWith(pattern.slice(0, -1))) {
            const rest = key.slice(pattern.length - 1)
            const matched = pickTarget(value)
            if (matched) {
              target = matched.replace("*", rest)
              break
            }
          }
        }
      }
      if (target) {
        const hit = tryFile(resolve(pkg.dir, target))
        if (hit) return hit
      }
    }
    return tryFile(resolve(pkg.dir, sub || "index")) ?? tryFile(resolve(pkg.dir, "src", sub || "index"))
  }

  return (from: string, spec: string): string | null => {
    if (spec.startsWith(".")) return tryFile(resolve(dirname(from), spec))
    if (spec.startsWith("@/")) {
      const pkg = pkgOf(from)
      return pkg ? tryFile(resolve(pkg.dir, "src", spec.slice(2))) : null
    }
    const match = spec.match(/^(@[^/]+\/[^/]+|[^@/][^/]*)(?:\/(.*))?$/)
    if (!match) return null
    const pkg = byName.get(match[1] as string)
    return pkg ? resolveExport(pkg, match[2] ?? "") : null
  }
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause
  if (!clause) return false
  if (clause.isTypeOnly) return true
  if (
    !clause.name &&
    clause.namedBindings &&
    ts.isNamedImports(clause.namedBindings) &&
    clause.namedBindings.elements.length > 0 &&
    clause.namedBindings.elements.every((el) => el.isTypeOnly)
  ) {
    return true
  }
  return false
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true
  if (
    node.exportClause &&
    ts.isNamedExports(node.exportClause) &&
    node.exportClause.elements.length > 0 &&
    node.exportClause.elements.every((el) => el.isTypeOnly)
  ) {
    return true
  }
  return false
}

function staticSpecs(file: string): string[] {
  const text = readFileSync(file, "utf8")
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, kind)
  const specs: string[] = []

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      if (!isTypeOnlyImport(stmt)) specs.push(stmt.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      if (!isTypeOnlyExport(stmt)) specs.push(stmt.moduleSpecifier.text)
    }
  }

  return specs
}

function findSccs(nodes: Set<string>, adj: Map<string, Set<string>>): string[][] {
  let nextIndex = 0
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const onStack = new Set<string>()
  const tarjanStack: string[] = []
  const cycles: string[][] = []

  const visit = (start: string) => {
    const frames: Array<{ node: string; neighbors: string[]; cursor: number }> = []
    const pushNode = (node: string) => {
      index.set(node, nextIndex)
      low.set(node, nextIndex)
      nextIndex++
      tarjanStack.push(node)
      onStack.add(node)
      const neighbors = [...(adj.get(node) ?? [])].filter((target) => nodes.has(target))
      frames.push({ node, neighbors, cursor: 0 })
    }

    pushNode(start)
    while (frames.length > 0) {
      const top = frames[frames.length - 1] as { node: string; neighbors: string[]; cursor: number }
      if (top.cursor < top.neighbors.length) {
        const next = top.neighbors[top.cursor++] as string
        if (!index.has(next)) {
          pushNode(next)
        } else if (onStack.has(next)) {
          low.set(top.node, Math.min(low.get(top.node) as number, index.get(next) as number))
        }
      } else {
        frames.pop()
        if (frames.length > 0) {
          const parent = frames[frames.length - 1] as { node: string }
          low.set(parent.node, Math.min(low.get(parent.node) as number, low.get(top.node) as number))
        }
        if (low.get(top.node) === index.get(top.node)) {
          const component: string[] = []
          let member: string
          do {
            member = tarjanStack.pop() as string
            onStack.delete(member)
            component.push(member)
          } while (member !== top.node)
          if (component.length > 1) cycles.push(component.sort())
        }
      }
    }
  }

  for (const node of nodes) {
    if (!index.has(node)) visit(node)
  }

  return cycles.sort((a, b) => a.length - b.length || (a[0] ?? "").localeCompare(b[0] ?? ""))
}

function formatCycles(cycles: string[][], adj: Map<string, Set<string>>): string {
  return cycles
    .map((component, idx) => {
      const members = new Set(component)
      const edges = component.flatMap((from) =>
        [...(adj.get(from) ?? [])]
          .filter((to) => members.has(to))
          .sort()
          .map((to) => `  ${toRel(from)} -> ${toRel(to)}`),
      )
      return `Cycle #${idx + 1} (${component.length} files):\n${edges.join("\n")}`
    })
    .join("\n\n")
}

test("packages/*/src has zero static runtime import cycles", () => {
  const pkgs = loadPackages()
  const files = collectSourceFiles(pkgs)
  const fileSet = new Set(files)
  const resolveSpec = createResolver(pkgs, fileSet)
  const adj = new Map<string, Set<string>>()
  let edgeCount = 0

  for (const file of files) {
    const out = new Set<string>()
    for (const spec of staticSpecs(file)) {
      const target = resolveSpec(file, spec)
      if (target && target !== file) out.add(target)
    }
    edgeCount += out.size
    adj.set(file, out)
  }

  expect(files.length).toBeGreaterThan(1000)
  expect(edgeCount).toBeGreaterThan(2000)

  const cycles = findSccs(fileSet, adj)
  expect(
    cycles.length,
    [
      `Found ${cycles.length} static runtime import cycle(s) in packages/*/src:`,
      "",
      formatCycles(cycles, adj),
      "",
      "Break each cycle by extracting shared types or pure logic into a leaf module (or switching type-only imports to `import type`).",
    ].join("\n"),
  ).toBe(0)
})
