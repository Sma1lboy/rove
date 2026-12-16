import { existsSync, readFileSync, readdirSync } from "node:fs"
import { builtinModules } from "node:module"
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
const NODE_BUILTINS = new Set(
  builtinModules.flatMap((mod) => {
    const bare = mod.replace(/^node:/, "")
    return [bare, `node:${bare}`]
  }),
)

type ExportTarget = string | { browser?: string; import?: string; default?: string; bun?: string; types?: string }
type WorkspacePackage = {
  dir: string
  name: string
  exports?: Record<string, ExportTarget>
}

const toRel = (file: string) => relative(ROOT, file).replaceAll("\\", "/")

function isNodeBuiltin(spec: string): boolean {
  if (spec.startsWith("node:") || spec.startsWith("bun:")) return true
  if (NODE_BUILTINS.has(spec)) return true
  const root = spec.split("/")[0] ?? ""
  return NODE_BUILTINS.has(root)
}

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
    return entry.browser ?? entry.import ?? entry.default ?? entry.bun ?? entry.types ?? null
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
  return (
    !clause.name &&
    clause.namedBindings !== undefined &&
    ts.isNamedImports(clause.namedBindings) &&
    clause.namedBindings.elements.length > 0 &&
    clause.namedBindings.elements.every((el) => el.isTypeOnly)
  )
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true
  return (
    node.exportClause !== undefined &&
    ts.isNamedExports(node.exportClause) &&
    node.exportClause.elements.length > 0 &&
    node.exportClause.elements.every((el) => el.isTypeOnly)
  )
}

const DYNAMIC_CALL = /\b(?:import|require)\s*\(/

function runtimeSpecs(file: string): string[] {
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

  if (DYNAMIC_CALL.test(text)) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const first = node.arguments[0]
        if (first && ts.isStringLiteral(first)) {
          if (node.expression.kind === ts.SyntaxKind.ImportKeyword) specs.push(first.text)
          else if (ts.isIdentifier(node.expression) && node.expression.text === "require") specs.push(first.text)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }

  return specs
}

function traceChain(file: string, parent: Map<string, string>): string {
  const chain: string[] = []
  let cur: string | undefined = file
  while (cur) {
    chain.unshift(toRel(cur))
    cur = parent.get(cur)
  }
  return chain.join(" -> ")
}

test("rove-web transitive runtime import closure pulls in zero Node builtins", () => {
  const pkgs = loadPackages()
  const files = collectSourceFiles(pkgs)
  const fileSet = new Set(files)
  const resolveSpec = createResolver(pkgs, fileSet)
  const webPkg = pkgs.find((pkg) => pkg.name === "rove-web")
  expect(webPkg).toBeDefined()

  const webSrc = `${webPkg?.dir}/src/`
  const seeds = files.filter((file) => file.startsWith(webSrc) || file.startsWith(`${webPkg?.dir}\\src\\`))
  const visited = new Set<string>(seeds)
  const parent = new Map<string, string>()
  const queue = [...seeds]
  const violations: string[] = []
  let coreVisited = 0
  let clientVisited = 0

  while (queue.length > 0) {
    const cur = queue.shift() as string
    const rel = toRel(cur)
    if (rel.startsWith("packages/rove-core/")) coreVisited++
    else if (rel.startsWith("packages/rove-client/")) clientVisited++

    for (const spec of runtimeSpecs(cur)) {
      if (isNodeBuiltin(spec)) {
        violations.push(`  ${traceChain(cur, parent)} => ${spec}`)
        continue
      }
      const target = resolveSpec(cur, spec)
      if (target && !visited.has(target)) {
        visited.add(target)
        parent.set(target, cur)
        queue.push(target)
      }
    }
  }

  expect(seeds.length).toBeGreaterThan(500)
  expect(coreVisited).toBeGreaterThan(30)
  expect(clientVisited).toBeGreaterThan(10)
  expect(
    violations,
    [
      `Found ${violations.length} Node/Bun builtin import(s) reachable from packages/rove-web/src:`,
      "",
      ...violations,
      "",
      "Browser-reachable modules must not import Node builtins at runtime.",
      "Split pure browser-safe logic into packages/rove-core/src/lib/pure/ (or a zero-Node leaf module), or use `import type` for type-only references.",
    ].join("\n"),
  ).toEqual([])
})
