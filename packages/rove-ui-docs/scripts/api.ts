import ts from "typescript"

export interface Prop {
  type: string
  required: boolean
  default?: string
}
export interface Api {
  components: { name: string; props: Record<string, Prop> }[]
  functions: { name: string; signature: string }[]
  constants: string[]
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim()
const exported = (node: ts.Node) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)

export function apiOf(path: string, code: string): Api {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const text = (node: ts.Node) => flat(node.getText(file))
  const types = new Map<string, ts.Node>()
  const objects = new Map<string, ts.ObjectLiteralExpression>()
  for (const node of file.statements) {
    if (ts.isTypeAliasDeclaration(node)) types.set(node.name.text, node.type)
    if (ts.isInterfaceDeclaration(node)) types.set(node.name.text, node)
    if (ts.isVariableStatement(node))
      for (const decl of node.declarationList.declarations) {
        let init = decl.initializer
        while (init && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init))) init = init.expression
        if (init && ts.isObjectLiteralExpression(init) && ts.isIdentifier(decl.name)) objects.set(decl.name.text, init)
      }
  }

  const typeText = (node: ts.TypeNode, depth = 0): string => {
    if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.KeyOfKeyword && ts.isTypeQueryNode(node.type)) {
      const keys = objects
        .get(text(node.type.exprName))
        ?.properties.map(
          (p) =>
            p.name &&
            JSON.stringify(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : text(p.name)),
        )
      if (keys?.length) return keys.join(" | ")
    }
    if (depth < 3 && ts.isTypeReferenceNode(node) && !node.typeArguments) {
      const target = types.get(text(node.typeName))
      if (target && ts.isTypeNode(target) && !ts.isTypeLiteralNode(target)) {
        const wide = typeText(target, depth + 1)
        return wide.length > 240 ? text(node) : wide
      }
    }
    return text(node)
  }

  const members = (node: ts.Node, depth = 0): Record<string, Prop> => {
    if (ts.isParenthesizedTypeNode(node)) return members(node.type, depth)
    if (ts.isIntersectionTypeNode(node)) return Object.assign({}, ...node.types.map((t) => members(t, depth)))
    if (ts.isTypeLiteralNode(node) || ts.isInterfaceDeclaration(node)) {
      const inherited = ts.isInterfaceDeclaration(node)
        ? (node.heritageClauses ?? []).flatMap((clause) => clause.types).map((t) => members(t, depth))
        : []
      const own = node.members
        .filter(ts.isPropertySignature)
        .map((m) => [text(m.name), { type: m.type ? typeText(m.type) : "unknown", required: !m.questionToken }])
      return Object.assign({}, ...inherited, Object.fromEntries(own))
    }
    const name =
      ts.isTypeReferenceNode(node) && !node.typeArguments
        ? text(node.typeName)
        : ts.isExpressionWithTypeArguments(node) && !node.typeArguments
          ? text(node.expression)
          : ""
    const target = types.get(name)
    if (target && depth < 4) return members(target, depth + 1)
    return { "...rest": { type: text(node), required: false } }
  }

  const api: Api = { components: [], functions: [], constants: [] }
  for (const node of file.statements) {
    if (!exported(node)) continue
    if (ts.isFunctionDeclaration(node) && node.name) {
      const name = node.name.text
      const param = node.parameters[0]
      if (!/^[A-Z]/.test(name) || !path.endsWith(".tsx")) {
        api.functions.push({
          name,
          signature: `(${node.parameters.map(text).join(", ")})${node.type ? ` => ${text(node.type)}` : ""}`,
        })
        continue
      }
      const props = param?.type ? members(param.type) : {}
      if (param && ts.isObjectBindingPattern(param.name))
        for (const el of param.name.elements) {
          const key = text(el.propertyName ?? el.name)
          if (el.initializer && props[key]) props[key].default = text(el.initializer)
        }
      api.components.push({ name, props })
    }
    if (ts.isVariableStatement(node))
      for (const decl of node.declarationList.declarations) {
        const init = decl.initializer
        if (init && ts.isArrowFunction(init))
          api.functions.push({
            name: text(decl.name),
            signature: `(${init.parameters.map(text).join(", ")})${init.type ? ` => ${text(init.type)}` : ""}`,
          })
        else api.constants.push(text(decl.name))
      }
  }
  return api
}

export function usageOf(code: string): { imports: string; jsx: string } | undefined {
  const file = ts.createSourceFile("demo.tsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const imports = file.statements
    .filter(ts.isImportDeclaration)
    .filter((node) => node.moduleSpecifier.getText(file).includes("/ui/rove/"))
    .map((node) => node.getText(file))
    .join("\n")
  const body = file.statements.find(
    (node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword),
  )?.body
  let expr = body?.statements.filter(ts.isReturnStatement).at(-1)?.expression
  while (expr && ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!expr) return undefined
  const fragment = ts.isJsxFragment(expr)
  const lines = (fragment ? code.slice(expr.openingFragment.end, expr.closingFragment.pos) : expr.getText(file))
    .split("\n")
    .filter((line) => line.trim())
  const width = (line: string) => line.match(/^\s*/)?.[0].length ?? 0
  const first = fragment ? width(lines[0] ?? "") : width(code.slice(0, expr.getStart(file)).split("\n").at(-1) ?? "")
  const indent = Math.min(first, ...lines.slice(1).map(width))
  const jsx = lines.map((line, i) => (i === 0 && !fragment ? line : line.slice(indent))).join("\n")
  return imports && jsx ? { imports, jsx } : undefined
}
